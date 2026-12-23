import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';
import {
  authAccounts,
  authSessions,
  authVerifications,
  identityTransfers,
  installationState,
  media,
  mediaAssets,
  parties,
  partyOwnership,
  partyParticipants,
  partyTransfers,
  workerDrains,
} from '@pleey/backend-database/schema';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { FileReference } from '@pleey/backend-file-storage/contracts';
import { FileStorageFixture } from '@pleey/backend-file-storage/testing';
import { createJobClient, JobClientMode, JobState } from '@pleey/backend-jobs/runtime';
import { partyRuntimeQueue } from '@pleey/backend-parties/deployment';
import { PartyTransferState, WorkerDrainState } from '@pleey/backend-parties/lifecycle';
import { NativePartyFixture } from '@pleey/backend-parties/testing';
import { IdentityTransferEffectKind, IdentityTransferState } from '@pleey/domain/identity';
import { sql } from 'drizzle-orm';
import { getRollbackPlans } from 'pg-boss';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { LegacyMediaPurpose } from '../domain/legacy-media-purpose.js';
import { MediaStorageMigrationFixture } from '../test-utils/media-storage-migration.fixture.js';
import { RestoredPartyLifecycleFixture } from '../test-utils/restored-party-lifecycle.fixture.js';
import { deployDatabase } from './deploy-database.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('production release upgrade', () => {
  it.skipIf(!serverUrl)(
    'finishes a delayed queue index migration before activation and preserves accepted work',
    async () => {
      // Arrange a previous queue schema with a recent background migration check.
      assert(serverUrl);
      const fixture = new NativeDatabaseFixture();
      onTestFinished(() => fixture.close());
      const database = await fixture.open(serverUrl, 'empty');
      const connectionString = database.$client.options.connectionString;
      assert(connectionString);
      const configuration = {
        connectionString,
        maxConnections: 1,
        connectionTimeoutMs: 2000,
        statementTimeoutMs: 10000,
      };
      const signal = new AbortController().signal;
      await deployDatabase(configuration, signal);
      const jobs = createJobClient(database, { mode: JobClientMode.PRODUCER, instanceName: 'queue-upgrade' });
      await jobs.start();
      onTestFinished(() => jobs.stop({ close: false }));
      const id = await jobs.send(partyRuntimeQueue.name, { version: 1, kind: 'activate', partyId: randomUUID() });
      assert(id);
      await database.$client.query(getRollbackPlans('pgboss', 49));
      await database.execute(sql`UPDATE pgboss.version SET bam_on = now()`);

      // Act
      await deployDatabase(configuration, signal);

      // Assert
      expect(await jobs.getBamStatus()).toEqual([expect.objectContaining({ status: 'completed' })]);
      expect(await jobs.getJobById(partyRuntimeQueue.name, id)).toMatchObject({ id, state: JobState.created });
      await new DatabaseReadiness(database, { log: () => {} }).wait({ timeoutMs: 5000 });
    },
    30000,
  );

  it.skipIf(!serverUrl || !process.env.FILE_STORAGE_TEST_S3_ENDPOINT)(
    'publishes a converted private object on real S3 before retiring its database original',
    async () => {
      // Arrange: the provider boundary must prove write/read verification and retained-object access.
      const fixture = await MediaStorageMigrationFixture.open(serverUrl);
      const database = fixture.processing.database;
      assert(process.env.FILE_STORAGE_TEST_S3_ENDPOINT);
      const storage = await FileStorageFixture.s3(process.env.FILE_STORAGE_TEST_S3_ENDPOINT);
      onTestFinished(async () => {
        try {
          for (const asset of await database.select().from(mediaAssets))
            await storage.delete(new FileReference(asset.objectKey));
        } finally {
          await fixture.close();
        }
      });
      const { targetId } = await fixture.seed(LegacyMediaPurpose.THEME_ASSET);
      assert('options' in database.$client && database.$client.options.connectionString);
      // Act
      await deployDatabase(
        {
          connectionString: database.$client.options.connectionString,
          maxConnections: 1,
          connectionTimeoutMs: 2000,
          statementTimeoutMs: 10000,
        },
        new AbortController().signal,
        { media: async () => ({ storage, processor: fixture.processor }) },
      );
      // Assert: the published reference points to the verified converted bytes, with no remaining original.
      const [asset] = await database.select().from(mediaAssets);
      expect(asset.id).toBe(targetId);
      expect(await fixture.processing.files.content(storage.read(new FileReference(asset.objectKey)))).toEqual(
        Buffer.from('converted'),
      );
      expect(await database.select().from(media)).toEqual([]);
      expect(await database.select({ ready: installationState.dataReady }).from(installationState)).toEqual([
        { ready: true },
      ]);
    },
    30000,
  );

  it.skipIf(!serverUrl)(
    'requires verified storage and completes the restored schema before runtime invalidation and activation',
    async () => {
      // Arrange: a real supported source schema with a durable original and played reference.
      const fixture = await MediaStorageMigrationFixture.open(serverUrl);
      onTestFinished(() => fixture.close());
      const database = fixture.processing.database;
      assert('options' in database.$client && database.$client.options.connectionString);
      const configuration = {
        connectionString: database.$client.options.connectionString,
        maxConnections: 1,
        connectionTimeoutMs: 2000,
        statementTimeoutMs: 10000,
      };
      const { original, targetId } = await fixture.seed(LegacyMediaPurpose.QUESTION, true);
      const party = await fixture.played(original.id);
      const signal = new AbortController().signal;
      const resources = async () => ({ storage: fixture.processing.files.storage, processor: fixture.processor });
      const before = await database.execute(
        sql`SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at`,
      );
      // Act + Assert: absent or inaccessible storage cannot modify source history or data.
      await expect(deployDatabase(configuration, signal)).rejects.toThrow('UPGRADE_MEDIA_STORAGE_REQUIRED');
      const create = vi
        .spyOn(fixture.processing.files.storage, 'create')
        .mockRejectedValueOnce(new Error('STORAGE_UNAVAILABLE'));
      onTestFinished(() => create.mockRestore());
      await expect(deployDatabase(configuration, signal, { media: resources })).rejects.toThrow('STORAGE_UNAVAILABLE');
      expect(
        (await database.execute(sql`SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at`))
          .rows,
      ).toEqual(before.rows);
      // Failure after schema preparation retains source bytes and keeps the new runtime unready.
      fixture.processor.process.mockRejectedValueOnce(new Error('PROCESSING_INTERRUPTED'));
      await expect(deployDatabase(configuration, signal, { media: resources })).rejects.toThrow(
        'PROCESSING_INTERRUPTED',
      );
      expect(await database.select({ id: media.id }).from(media)).toEqual([{ id: original.id }]);
      await expect(new DatabaseReadiness(database, { log: () => {} }).wait({ timeoutMs: 50 })).rejects.toThrow(
        'DATABASE_READINESS_TIMEOUT',
      );
      await deployDatabase(configuration, signal, { media: resources, restore: true });
      await deployDatabase(configuration, signal);
      expect(await database.select({ id: mediaAssets.id }).from(mediaAssets)).toEqual([{ id: targetId }]);
      expect(await database.select({ played: parties.playedContent }).from(parties)).toEqual([
        {
          played: {
            stages: [
              {
                label: 'Retained stage',
                points: 1000,
                media: { id: targetId, mimeType: 'image/webp', uri: `/api/media/${targetId}` },
              },
            ],
          },
        },
      ]);
      expect(
        (
          await database.execute(sql`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND
      ((table_name = 'questions' AND column_name = 'question_media_id') OR
       (table_name = 'theme_assets' AND column_name = 'media_id') OR
       (table_name = 'parties' AND column_name = 'legacy_context'))`)
        ).rows,
      ).toEqual([]);
      expect(await database.select({ id: media.id }).from(media)).toEqual([{ id: original.id }]);
      expect(await database.select({ id: parties.id }).from(parties)).toEqual([{ id: party.id }]);
      await new DatabaseReadiness(database, { log: () => {} }).wait({ timeoutMs: 5000 });
    },
    30000,
  );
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
      const lifecycle = await new RestoredPartyLifecycleFixture().seed(database, before.authorityEpoch, party.id);
      // Act + Assert: only an explicit disaster restore invalidates native authority.
      await deployDatabase(configuration, signal);
      expect(await fixture.authentication.api.getSession({ headers: host.headers })).not.toBeNull();
      await deployDatabase(configuration, signal, { restore: true });
      const restoredDrains = await database.select().from(workerDrains);
      const restoredTransfers = await database.select().from(partyTransfers);
      expect(restoredDrains.find((row) => row.id === lifecycle.completedDrain.id)).toEqual(lifecycle.completedDrain);
      expect(restoredTransfers.find((row) => row.id === lifecycle.completedTransfer.id)).toEqual(
        lifecycle.completedTransfer,
      );
      expect(restoredDrains.find((row) => row.id === lifecycle.unfinishedDrain.id)).toMatchObject({
        state: WorkerDrainState.CANCELED,
        cancellationRequested: true,
        terminalAt: expect.any(Date),
      });
      expect(restoredTransfers.find((row) => row.id === lifecycle.unfinishedTransfer.id)).toMatchObject({
        state: PartyTransferState.CANCELED,
        terminalAt: expect.any(Date),
      });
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
