import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  authAccounts,
  authSessions,
  authVerifications,
  identityTransfers,
  installationState,
  parties,
  partyOwnership,
  partyParticipants,
} from '@pleey/backend-database/schema';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { createJobClient, JobClientMode } from '@pleey/backend-jobs/runtime';
import { NativePartyFixture } from '@pleey/backend-parties/testing';
import { IdentityTransferEffectKind, IdentityTransferState } from '@pleey/domain/identity';
import { describe, expect, it, onTestFinished } from 'vitest';
import { deployDatabase } from './deploy-database.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('production database migration task', () => {
  it.skipIf(!serverUrl)(
    'invalidates restored authority and proofs while keeping history and accepted work',
    async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      onTestFinished(() => fixture.close());
      await fixture.open(serverUrl);
      const database = fixture.fixture.database;
      assert('options' in database.$client && database.$client.options.connectionString);
      const configuration = {
        connectionString: database.$client.options.connectionString,
        maxConnections: 1,
        connectionTimeoutMs: 2000,
        statementTimeoutMs: 10_000,
      };
      const signal = new AbortController().signal;
      await deployDatabase(configuration, signal);
      const { party, host } = await fixture.party(await fixture.user('registered'));
      const participant = await fixture.participant(party.id);
      const secondGuest = await fixture.user(true);
      const effects = [
        { kind: IdentityTransferEffectKind.TRANSFERRED, participantId: participant.participant.id, partyId: party.id },
      ];
      const expiresAt = new Date(Date.now() + 3600_000);
      await database.insert(identityTransfers).values([
        {
          sourceIdentityId: participant.user.id,
          sourceUserId: participant.user.id,
          sourceSessionId: participant.session.id,
          expiresAt,
        },
        {
          sourceIdentityId: secondGuest.user.id,
          sourceUserId: secondGuest.user.id,
          sourceSessionId: secondGuest.session.id,
          targetUserId: host.user.id,
          targetSessionId: host.session.id,
          verifiedAt: new Date(),
          state: IdentityTransferState.APPLYING,
          committedEffects: effects,
          expiresAt,
        },
      ]);
      await database.insert(partyOwnership).values({
        partyId: party.id,
        workerInstanceId: randomUUID(),
        leaseToken: randomUUID(),
        generation: 7,
        expiresAt,
      });
      await fixture.authentication.api.requestPasswordReset({
        body: { email: host.user.email, redirectTo: 'http://localhost:3000/reset' },
      });
      expect(await database.select().from(authVerifications)).not.toHaveLength(0);
      const accounts = await database.select().from(authAccounts);
      const jobs = createJobClient(database, { mode: JobClientMode.PRODUCER, instanceName: 'restore-verification' });
      jobs.on('error', () => {});
      await jobs.start();
      onTestFinished(() => jobs.stop({ close: false }));
      const jobId = await jobs.send('party-runtime-v1', { version: 1, kind: 'activate', partyId: party.id });
      assert(jobId);
      const [before] = await database.select().from(installationState);
      // Act + Assert: only an explicit disaster restore invalidates native authority.
      await deployDatabase(configuration, signal);
      expect(await fixture.authentication.api.getSession({ headers: host.headers })).not.toBeNull();
      await deployDatabase(configuration, signal, { restore: true });
      expect(await fixture.authentication.api.getSession({ headers: host.headers })).toBeNull();
      expect(await database.select().from(authSessions)).toEqual([]);
      expect(await database.select().from(authVerifications)).toEqual([]);
      expect(await database.select().from(authAccounts)).toEqual(accounts);
      const transfers = await database.select().from(identityTransfers);
      expect(transfers.find((row) => row.sourceUserId === participant.user.id)).toMatchObject({
        state: IdentityTransferState.RESTORE_INVALIDATED,
        generation: 2,
        committedEffects: [],
      });
      expect(transfers.find((row) => row.sourceUserId === secondGuest.user.id)).toMatchObject({
        state: IdentityTransferState.RESTORE_INVALIDATED_PARTIAL,
        generation: 2,
        committedEffects: effects,
        targetSessionId: null,
        consent: null,
      });
      expect(await database.select().from(partyOwnership)).toMatchObject([
        { partyId: party.id, generation: 8, workerInstanceId: null, leaseToken: null },
      ]);
      expect(await database.select().from(parties)).toMatchObject([
        { id: party.id, gameId: party.gameId, hostControllerId: null, hostControllerGeneration: 2 },
      ]);
      expect(await database.select().from(partyParticipants)).toMatchObject([
        { id: participant.participant.id, userId: participant.user.id, controllerId: null, controllerGeneration: 2 },
      ]);
      expect(await jobs.getJobById('party-runtime-v1', jobId)).not.toBeNull();
      const [after] = await database.select().from(installationState);
      expect(after.authorityEpoch).not.toBe(before.authorityEpoch);
      expect(after.dataReady).toBe(true);
      await deployDatabase(configuration, signal, { restore: true });
      expect(await database.select().from(identityTransfers)).toEqual(transfers);
      const signedIn = await fixture.authentication.api.signInEmail({
        body: { email: host.user.email, password: 'synthetic-host-password' },
        asResponse: true,
      });
      const freshHeaders = fixture.fixture.headers(signedIn);
      await deployDatabase(configuration, signal);
      expect(await fixture.authentication.api.getSession({ headers: freshHeaders })).not.toBeNull();
    },
    30_000,
  );

  it.skipIf(!serverUrl)(
    'initializes application and native job schemas with a one-connection pool and can be rerun',
    async () => {
      // Arrange: exercise the composed migration task, not just independent schema helpers.
      assert(serverUrl);
      const fixture = new NativeDatabaseFixture();
      const database = await fixture.open(serverUrl, 'empty');
      assert(database.$client.options.connectionString);
      const configuration = {
        connectionString: database.$client.options.connectionString,
        maxConnections: 1,
        connectionTimeoutMs: 2000,
        statementTimeoutMs: 10_000,
      };
      try {
        // Act
        await deployDatabase(configuration, new AbortController().signal);
        await deployDatabase(configuration, new AbortController().signal);
        const jobs = createJobClient(database, {
          mode: JobClientMode.PRODUCER,
          instanceName: 'migration-verification',
        });
        jobs.on('error', () => {});
        try {
          await jobs.start();
          // Assert: both runtime owners are usable after the one readiness marker is committed.
          expect(await database.select({ ready: installationState.dataReady }).from(installationState)).toEqual([
            { ready: true },
          ]);
          expect(await database.select().from(authAccounts)).toEqual([]);
          expect((await jobs.getQueues()).map((queue) => queue.name)).toEqual(
            expect.arrayContaining([
              'party-runtime-v1',
              'identity-password-reset-v1',
              'identity-transfer-v1',
              'identity-retirement-v1',
              'identity-maintenance-v1',
            ]),
          );
        } finally {
          await jobs.stop({ close: false });
        }
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );
});
