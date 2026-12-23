import {
  DatabasePartyStatus,
  organizationMembers,
  parties,
  partyParticipants,
  roundExecutions,
  scores,
} from '@pleey/backend-database/schema';
import { GameIdentifier } from '@pleey/backend-games/api';
import { QuizPlayableContentPolicy } from '@pleey/backend-games/domain';
import { lockGameForAuthoring } from '@pleey/backend-games/infrastructure';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { UserIdentifier } from '@pleey/backend-identity/api';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { JobClientMode, type PgBoss } from '@pleey/backend-jobs/runtime';
import { createTestJobClient } from '@pleey/backend-jobs/testing';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { CURATED_THEME_DOCUMENTS } from '@pleey/backend-themes/domain';
import { GameErrorCode } from '@pleey/domain/errors';
import {
  DEFAULT_PARTY_SETTINGS,
  PartyHistoryRole,
  PartyParticipantStatus,
  PartyRole,
  PartyRoundState,
  PartyRuntimePhase,
  PartySettingsPolicy,
} from '@pleey/domain/party';
import { count, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import { PartyRuntimeOperationKind } from '../../application/shared/ports/party-runtime-operations.js';
import { PartyIdentifier } from '../../application/shared/services/identifiers/party-identifier.js';
import { PartyPinIdentifier } from '../../application/shared/services/identifiers/party-pin-identifier.js';
import { GamePermissionPolicy } from '../../domain/management/services/game-permission-policy.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { DrizzlePartyProjectionReader } from '../runtime/drizzle-party-projection-reader.js';
import { PARTY_RUNTIME_QUEUE, partyRuntimeQueue } from '../runtime/party-runtime-queue.js';
import { DrizzlePartyHistory } from './drizzle-party-history.js';
import { DrizzlePartyManagement } from './drizzle-party-management.js';
import { PartySummaryMapper } from './party-summary-mapper.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzlePartyManagement', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('atomically accepts activation and serializes game/host claims with current membership and session checks', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      let jobs: PgBoss | undefined;
      // Act + Assert
      try {
        await fixture.open(serverUrl, 4);
        jobs = createTestJobClient(fixture.fixture.database, {
          mode: JobClientMode.MIGRATION,
          instanceName: 'party-management-qualification',
        });
        jobs.on('error', () => {
          throw new Error('ISOLATED_JOBS_ERROR');
        });
        await jobs.start();
        await jobs.createQueue(partyRuntimeQueue.name, partyRuntimeQueue.options);
        const first = await fixture.game();
        const second = await fixture.game(first.host);
        for (const scope of [first, second]) {
          await fixture.quiz(scope.game.id);
          await fixture.database
            .insert(organizationMembers)
            .values({ userId: first.host.user.id, organizationId: scope.organization.id, role: 'owner' });
        }
        const history = new DrizzlePartyHistory(
          fixture.database,
          new PartySummaryMapper(new PartyIdentifier(), new PartyPinIdentifier(), new GameIdentifier()),
          new PaginationQueryNormalizer(),
        );
        const management = new DrizzlePartyManagement(
          fixture.database,
          new PartySummaryMapper(new PartyIdentifier(), new PartyPinIdentifier(), new GameIdentifier()),
          new PartyIdentifier(),
          jobs,
          history,
          new PartySettingsPolicy(),
          new GamePermissionPolicy(),
          lockGameForAuthoring,
          new DrizzleSessionAccess(),
          new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
        );
        const command = (gameId: string, pin: string, host = first.host) => ({
          gameId: new GameIdentifier().parse(gameId),
          hostUserId: new UserIdentifier().parse(host.user.id),
          sessionId: host.session.id,
          pin: new PartyPinIdentifier().parse(pin),
          settings: DEFAULT_PARTY_SETTINGS,
          themeDocument: CURATED_THEME_DOCUMENTS['solar-grid'],
          privatePartyPasswordHash: 'opaque-native-password-verifier',
        });
        const unavailableQueue = vi.spyOn(jobs, 'send').mockRejectedValueOnce(new Error('QUEUE_UNAVAILABLE'));
        await expect(management.createParty(command(first.game.id, '123456'))).rejects.toThrow('QUEUE_UNAVAILABLE');
        unavailableQueue.mockRestore();
        expect(await fixture.database.select({ total: count() }).from(parties)).toEqual([{ total: 0 }]);

        const attempts = await Promise.allSettled([
          management.createParty(command(first.game.id, '123456')),
          management.createParty(command(second.game.id, '123457')),
        ]);
        expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
        const [created] = await fixture.database.select().from(parties);
        expect(created).toMatchObject({
          isPrivate: true,
          settings: DEFAULT_PARTY_SETTINGS,
          themeDocument: CURATED_THEME_DOCUMENTS['solar-grid'],
        });
        expect(await jobs.findJobs(PARTY_RUNTIME_QUEUE, { limit: 10 })).toMatchObject([
          { data: { kind: PartyRuntimeOperationKind.ACTIVATE, partyId: created.id } },
        ]);
        expect(
          (await management.listUserParties({ userId: command(first.game.id, '123458').hostUserId })).items,
        ).toMatchObject([{ partyId: created.id, role: PartyRole.HOST }]);

        await fixture.database
          .update(parties)
          .set({ status: DatabasePartyStatus.ENDED, endedAt: new Date() })
          .where(eq(parties.id, created.id));
        const other = await fixture.user();
        await expect(management.createParty(command(first.game.id, '123459', other))).rejects.toThrow('GAME_NOT_FOUND');
        await fixture.database
          .insert(organizationMembers)
          .values({ userId: other.user.id, organizationId: first.organization.id, role: 'member' });
        const sameGame = await Promise.allSettled([
          management.createParty(command(first.game.id, '123460')),
          management.createParty(command(first.game.id, '123461', other)),
        ]);
        expect(sameGame.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
        await expect(
          management.createParty({ ...command(second.game.id, '123462'), sessionId: uuidv7() }),
        ).rejects.toThrow(GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
      } finally {
        vi.restoreAllMocks();
        await jobs?.stop();
        await fixture.close();
      }
    });

    it('lists captured participation across workspaces without exposing open or interrupted scoring', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      // Act + Assert
      try {
        await fixture.open(serverUrl);
        const player = await fixture.user();
        const first = await fixture.party();
        const second = await fixture.party();
        const memberships = await fixture.database
          .insert(partyParticipants)
          .values(
            [first, second].map(({ party }) => ({
              userId: player.user.id,
              partyId: party.id,
              displayName: 'Captured participant',
              activePlayerClaim: false,
              status: PartyParticipantStatus.FINISHED,
            })),
          )
          .returning();
        const rounds = await fixture.database
          .insert(roundExecutions)
          .values([
            { partyId: first.party.id, stageId: uuidv7(), stagePosition: 0, state: PartyRoundState.CLOSED },
            { partyId: first.party.id, stageId: uuidv7(), stagePosition: 1, state: PartyRoundState.OPEN },
            {
              partyId: first.party.id,
              stageId: uuidv7(),
              stagePosition: 2,
              state: PartyRoundState.INTERRUPTED,
              scoringExcluded: true,
            },
            {
              partyId: first.party.id,
              stageId: uuidv7(),
              stagePosition: 3,
              state: PartyRoundState.CLOSED,
              scoringExcluded: true,
            },
          ])
          .returning();
        await fixture.database.insert(scores).values([
          ...rounds.map((round, index) => ({
            partyId: first.party.id,
            participantId: memberships[0].id,
            roundExecutionId: round.id,
            points: (index + 1) * 100,
          })),
          {
            partyId: second.party.id,
            participantId: memberships[1].id,
            points: 400,
            scoringFacts: { version: 0, correctStages: 2 },
          },
        ]);
        await fixture.database
          .update(parties)
          .set({ status: DatabasePartyStatus.ENDED, phase: PartyRuntimePhase.ENDED, endedAt: new Date() })
          .where(eq(parties.id, second.party.id));
        const reader = new DrizzlePartyHistory(
          fixture.database,
          new PartySummaryMapper(new PartyIdentifier(), new PartyPinIdentifier(), new GameIdentifier()),
          new PaginationQueryNormalizer(),
        );
        const userId = new UserIdentifier().parse(player.user.id);
        const history = await reader.list(userId, {});
        expect(history.totalCount).toBe(2);
        expect(history.items.find((item) => item.partyId === first.party.id)).toMatchObject({
          role: PartyHistoryRole.PLAYER,
          points: 100,
        });
        expect(history.items.find((item) => item.partyId === second.party.id)).toMatchObject({
          role: PartyHistoryRole.PLAYER,
          points: 400,
        });
        expect((await reader.listParties({ userId })).items.map((item) => item.role)).toEqual([
          PartyRole.PLAYER,
          PartyRole.PLAYER,
        ]);
        const outsider = await fixture.user();
        expect((await reader.list(new UserIdentifier().parse(outsider.user.id), {})).totalCount).toBe(0);
        // Imported results must remain visible in the party itself, independently of native round records.
        const workerInstanceId = uuidv7();
        const leaseToken = uuidv7();
        const owner = await new DrizzlePartyLockStore(fixture.database, workerInstanceId).acquire(
          second.party.id,
          leaseToken,
          60_000,
        );
        if (!owner.acquired) throw new Error('Expected history owner');
        const projection = await new DrizzlePartyProjectionReader(
          fixture.database,
          new PartySettingsPolicy(),
          new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
        ).read({
          partyId: second.party.id,
          workerInstanceId,
          leaseToken,
          generation: owner.fencingToken,
        });
        expect(projection.participants).toMatchObject([{ id: memberships[1].id, totalScore: 400, correctStages: 2 }]);
      } finally {
        await fixture.close();
      }
    });
  });
});
