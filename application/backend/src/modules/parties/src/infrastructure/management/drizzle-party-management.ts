import { Inject, Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  DatabasePartyStatus,
  games,
  organizationMembers,
  organizations,
  parties,
  projects,
  users,
} from '@pleey/backend-database/schema';
import { GameIdentifier } from '@pleey/backend-games/api';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { UserIdentifier } from '@pleey/backend-identity/api';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { jobTransaction, PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { ThemeIdentifier } from '@pleey/backend-themes/api';
import { OrganizationIdentifier, ProjectIdentifier } from '@pleey/backend-workspaces/api';
import type { GameId } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { PartySettingsPolicy } from '@pleey/domain/party';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import {
  type CreatePartyCommand,
  type ListPartiesQuery,
  type ManagedGameContext,
  PartyManagementPort,
} from '../../application/shared/ports/party-management.port.js';
import { PartyRuntimeOperationKind } from '../../application/shared/ports/party-runtime-operations.js';
import { PartyIdentifier } from '../../application/shared/services/identifiers/party-identifier.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { PinAlreadyInUseError } from '../../domain/errors/pin-already-in-use.error.js';
import { GamePermissionPolicy } from '../../domain/management/services/game-permission-policy.js';
import { type AuthoredGameLock, AuthoredGameLockProvider } from '../content/authored-game-lock.js';
import { PARTY_RUNTIME_QUEUE } from '../runtime/party-runtime-queue.js';
import { DrizzlePartyHistory } from './drizzle-party-history.js';
import { PartySummaryMapper } from './party-summary-mapper.js';

const activeStatuses = [DatabasePartyStatus.WAITING, DatabasePartyStatus.ACTIVE, DatabasePartyStatus.PAUSED];

@Injectable()
export class DrizzlePartyManagement extends PartyManagementPort {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly summaries: PartySummaryMapper,
    private readonly partyIdentifier: PartyIdentifier,
    @Inject(PgBoss) private readonly jobs: PgBoss,
    private readonly history: DrizzlePartyHistory,
    private readonly settings: PartySettingsPolicy,
    private readonly policy: GamePermissionPolicy,
    @Inject(AuthoredGameLockProvider) private readonly lockAuthoredGame: AuthoredGameLock,
    private readonly sessionAccess: DrizzleSessionAccess,
    private readonly authored: DrizzlePlayableContentReader,
  ) {
    super();
  }

  async findManagedGame(gameId: GameId): Promise<ManagedGameContext | null> {
    const [scope] = await this.database
      .select({ gameId: games.id, project: projects, organization: organizations })
      .from(games)
      .innerJoin(projects, eq(projects.id, games.projectId))
      .innerJoin(organizations, eq(organizations.id, projects.organizationId))
      .where(
        and(eq(games.id, gameId), isNull(games.deletedAt), isNull(projects.deletedAt), isNull(organizations.deletedAt)),
      );
    if (!scope) return null;
    const themes = new ThemeIdentifier();
    return {
      gameId: new GameIdentifier().parse(scope.gameId),
      projectId: new ProjectIdentifier().parse(scope.project.id),
      organizationId: new OrganizationIdentifier().parse(scope.organization.id),
      projectDefaultThemeId: themes.parse(scope.project.defaultThemeId),
      organizationDefaultThemeId: themes.parse(scope.organization.defaultThemeId),
      projectDefaultSettings: this.settings.normalizeOptional(scope.project.defaultPartySettings),
      organizationDefaultSettings: this.settings.normalizeOptional(scope.organization.defaultPartySettings),
    };
  }

  async findActivePartyByGameId(gameId: GameId) {
    const [party] = await this.database
      .select({ id: parties.id, hostId: parties.hostId })
      .from(parties)
      .where(and(eq(parties.gameId, gameId), isNull(parties.deletedAt), inArray(parties.status, activeStatuses)))
      .orderBy(desc(parties.createdAt), desc(parties.id))
      .limit(1);
    return party
      ? { partyId: this.partyIdentifier.parse(party.id), hostUserId: new UserIdentifier().parse(party.hostId) }
      : null;
  }

  async findActivePartiesByHostId(hostUserId: UserId) {
    const records = await this.database
      .select({ id: parties.id, gameId: parties.gameId })
      .from(parties)
      .where(and(eq(parties.hostId, hostUserId), isNull(parties.deletedAt), inArray(parties.status, activeStatuses)))
      .orderBy(desc(parties.createdAt), desc(parties.id));
    return records.map((party) => ({
      partyId: this.partyIdentifier.parse(party.id),
      gameId: new GameIdentifier().parse(party.gameId),
    }));
  }

  async createParty(command: CreatePartyCommand) {
    try {
      return await this.database.transaction(async (transaction) => {
        // Same user -> authoring lock order as first start. This also serializes host claims.
        await transaction.select({ id: users.id }).from(users).where(eq(users.id, command.hostUserId)).for('update');
        const access = await this.sessionAccess.read(transaction, [command.sessionId]);
        const host = access.current({ userId: command.hostUserId, sessionId: command.sessionId });
        if (!host) throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
        this.policy.assertHost(host.isAnonymous);
        const game = await this.lockAuthoredGame(transaction, command.gameId);
        const [project] = await transaction
          .select({ organizationId: projects.organizationId })
          .from(projects)
          .where(eq(projects.id, game.projectId));
        const [member] = await transaction
          .select({ id: organizationMembers.id })
          .from(organizationMembers)
          .where(
            and(
              eq(organizationMembers.organizationId, project.organizationId),
              eq(organizationMembers.userId, host.id),
              isNull(organizationMembers.deletedAt),
            ),
          )
          .for('share');
        this.policy.assertMembership(game.id, Boolean(member));
        const [gameConflict] = await transaction
          .select({ partyId: parties.id, hostUserId: parties.hostId })
          .from(parties)
          .where(and(eq(parties.gameId, game.id), isNull(parties.deletedAt), inArray(parties.status, activeStatuses)))
          .limit(1);
        const hostConflicts = await transaction
          .select({ partyId: parties.id, gameId: parties.gameId })
          .from(parties)
          .where(and(eq(parties.hostId, host.id), isNull(parties.deletedAt), inArray(parties.status, activeStatuses)));
        this.policy.assertCanCreate({
          gameId: game.id,
          hostUserId: host.id,
          gameConflict: gameConflict ?? null,
          hostConflicts,
          stageCount: await this.authored.count(transaction, game.id),
        });
        const finalAccess = await this.sessionAccess.read(transaction, [command.sessionId]);
        if (!finalAccess.current({ userId: command.hostUserId, sessionId: command.sessionId }))
          throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
        const [party] = await transaction
          .insert(parties)
          .values({
            gameId: game.id,
            hostId: host.id,
            pin: command.pin,
            passwordHash: command.privatePartyPasswordHash,
            isPrivate: Boolean(command.privatePartyPasswordHash),
            settings: this.settings.copy(command.settings),
            themeDocument: command.themeDocument,
          })
          .returning();
        const accepted = await this.jobs.send(
          PARTY_RUNTIME_QUEUE,
          { version: 1, kind: PartyRuntimeOperationKind.ACTIVATE, partyId: party.id },
          { db: jobTransaction(transaction) },
        );
        if (!accepted) throw new OperationalError('PARTY_ACTIVATION_NOT_ACCEPTED');
        return this.summaries.map(party, host.id);
      });
    } catch (error) {
      const cause = error instanceof Error && error.cause ? error.cause : error;
      if (
        typeof cause === 'object' &&
        cause &&
        'code' in cause &&
        cause.code === '23505' &&
        'constraint' in cause &&
        cause.constraint === 'parties_pin_key'
      )
        throw new PinAlreadyInUseError({ operation: 'drizzle-party-management' });
      throw error;
    }
  }

  listUserParties(query: ListPartiesQuery) {
    return this.history.listParties(query);
  }
}
