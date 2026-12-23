import {
  authSessions,
  DatabasePartyStatus,
  games,
  organizations,
  parties,
  partyParticipants,
  projects,
  users,
} from '@pleey/backend-database/schema';
import { JobClientMode, type PgBoss } from '@pleey/backend-jobs/runtime';
import { createTestJobClient } from '@pleey/backend-jobs/testing';
import { DEFAULT_PARTY_SETTINGS, PartyParticipantStatus } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { CompleteAuthenticationTransferUseCase } from '../../../application/linking/use-cases/complete-authentication-transfer-use-case.js';
import { ProcessIdentityTransferUseCase } from '../../../application/linking/use-cases/process-identity-transfer-use-case.js';
import { InitializeAuthenticatedSessionUseCase } from '../../../application/session/use-cases/initialize-authenticated-session-use-case.js';
import { PrepareAuthenticationUseCase } from '../../../application/session/use-cases/prepare-authentication-use-case.js';
import { AdministratorPolicy } from '../../../domain/services/administrator-policy.js';
import { AuthenticationEntryPolicy } from '../../../domain/services/authentication-entry-policy.js';
import { AuthenticationMutationPolicy } from '../../../domain/services/authentication-mutation-policy.js';
import { GuestRetirementPolicy } from '../../../domain/services/guest-retirement-policy.js';
import { IdentityTransferPolicy } from '../../../domain/services/identity-transfer-policy.js';
import { AuthenticationRequestLimits } from '../../../infrastructure/authentication-request-limits.js';
import { createAuthentication } from '../../../infrastructure/create-authentication.js';
import { DrizzleGuestRetirement } from '../../../infrastructure/drizzle-guest-retirement.js';
import { DrizzleIdentityTransferStore } from '../../../infrastructure/drizzle-identity-transfer-store.js';
import type { GuestParticipationRetirement } from '../../../infrastructure/guest-participation-retirement.js';
import { identityJobQueues } from '../../../infrastructure/identity-job-queues.js';
import { NativePasswordService } from '../../../infrastructure/native-password-service.js';
import { NativeAuthenticationFixture } from './native-authentication.fixture.js';

export class IdentityMaintenanceFixture extends NativeAuthenticationFixture {
  jobs!: PgBoss;
  retirement!: DrizzleGuestRetirement;
  transfers!: DrizzleIdentityTransferStore;

  async open(url?: string) {
    const auth = await super.open(url);
    this.jobs = createTestJobClient(this.database, {
      mode: JobClientMode.MIGRATION,
      instanceName: 'identity-maintenance-qualification',
    });
    this.jobs.on('error', () => {
      throw new Error('ISOLATED_JOBS_ERROR');
    });
    await this.jobs.start();
    for (const queue of identityJobQueues) await this.jobs.createQueue(queue.name, queue.options);
    this.transfers = new DrizzleIdentityTransferStore(this.database, this.jobs, new IdentityTransferPolicy());
    return auth;
  }

  configureRetirement(participation: GuestParticipationRetirement): void {
    this.retirement = new DrizzleGuestRetirement(this.database, this.jobs, new GuestRetirementPolicy(), participation);
  }

  configuredAuthentication() {
    const administrators = new AdministratorPolicy();
    const processTransfer = new ProcessIdentityTransferUseCase(this.transfers, {
      execute: async () => {
        throw new Error('PARTY_BOUNDARY_NOT_IN_THIS_FIXTURE');
      },
    });
    return createAuthentication(
      {
        publicOrigin: 'http://localhost:3000',
        trustedOrigins: ['http://localhost:3000'],
        secret: 'isolated-authentication-qualification-secret-with-no-deployment-value',
        resetTokenLifetimeSeconds: 1800,
      },
      {
        database: this.database,
        administrators,
        mutations: new AuthenticationMutationPolicy(administrators),
        requestLimits: new AuthenticationRequestLimits(
          this.database,
          'isolated-authentication-qualification-secret-with-no-deployment-value',
        ),
        transfers: this.transfers,
        prepare: new PrepareAuthenticationUseCase(new AuthenticationEntryPolicy(), this.transfers, null),
        completeTransfer: new CompleteAuthenticationTransferUseCase(this.transfers, processTransfer),
        initializeSession: new InitializeAuthenticatedSessionUseCase({ ensure: async () => {} }),
        resetDelivery: null,
        reportFailure: () => {},
        passwords: new NativePasswordService(),
      },
    );
  }

  async age(userId: string, milliseconds = 2 * 3600_000) {
    await this.database
      .update(users)
      .set({ createdAt: new Date(Date.now() - milliseconds) })
      .where(eq(users.id, userId));
  }

  async expireSessions(userId: string) {
    await this.database
      .update(authSessions)
      .set({ expiresAt: new Date(0) })
      .where(eq(authSessions.userId, userId));
  }

  async participation(userId: string, endedAt: Date | null) {
    const id = uuidv7();
    const [host] = await this.database
      .insert(users)
      .values({ username: `host-${id}`, email: `${id}@example.test` })
      .returning();
    const [organization] = await this.database.insert(organizations).values({ name: 'History' }).returning();
    const [project] = await this.database
      .insert(projects)
      .values({ organizationId: organization.id, name: 'History' })
      .returning();
    const [game] = await this.database
      .insert(games)
      .values({ projectId: project.id, type: 'quiz', title: 'History' })
      .returning();
    const [party] = await this.database
      .insert(parties)
      .values({
        gameId: game.id,
        hostId: host.id,
        pin: id,
        settings: DEFAULT_PARTY_SETTINGS,
        themeDocument: {},
        endedAt,
        status: endedAt ? DatabasePartyStatus.ENDED : DatabasePartyStatus.WAITING,
      })
      .returning();
    const [participant] = await this.database
      .insert(partyParticipants)
      .values({
        userId,
        partyId: party.id,
        displayName: 'Captured guest',
        avatarSeed: id,
        activePlayerClaim: !endedAt,
        status: endedAt ? PartyParticipantStatus.FINISHED : PartyParticipantStatus.ADMITTED,
      })
      .returning();
    return participant;
  }

  async close() {
    await this.jobs?.stop();
    await super.close();
  }
}
