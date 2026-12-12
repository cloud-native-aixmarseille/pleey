import { DatabasePartyStatus, parties, partyTransfers, workerDrains } from '@pleey/backend-database/schema';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import { PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../../domain/lifecycle/enums/worker-admission-state.js';
import { WorkerDrainDeferral, WorkerDrainState } from '../../domain/lifecycle/enums/worker-drain-state.js';
import { NativeWorkerLifecycleFixture } from '../../test-utils/fixtures/integration/native-worker-lifecycle-fixture.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { COORDINATION_START_QUEUE } from './coordination-start-queue.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe('DrizzleWorkerDrainPersistence', () => {
  it.skipIf(!serverUrl)('refills bounded handover slots once across concurrent reconciliation', async () => {
    // Arrange: more live parties than simultaneous handover slots.
    const fixture = new NativeWorkerLifecycleFixture();
    try {
      await fixture.open(serverUrl);
      const source = await fixture.worker();
      const destination = await fixture.worker();
      const running = [];
      for (let index = 0; index < 5; index++) running.push(await fixture.runningParty(source.id));
      const request = fixture.factory.request({
        operationId: uuidv7(),
        installationId: fixture.installationId,
        workerInstanceId: source.id,
        platformReference: source.platformReference,
      });
      const capacity = fixture.inventory(source.id, destination.id);
      const sourceCapacity = {
        ...capacity.workers[0],
        parties: running.length,
        connections: running.length * 50,
        rooms: running.map(({ party }) => ({ partyId: party.id, roomId: uuidv7(), connections: 50 })),
      };
      const inventory = { ...capacity, workers: [sourceCapacity, capacity.workers[1]] };

      // Act + Assert: retries cannot fill beyond the two in-flight transfers.
      await fixture.drains.begin(request, inventory);
      const initial = await fixture.database.select().from(partyTransfers).orderBy(partyTransfers.partyId);
      expect(initial).toHaveLength(2);
      await Promise.all([
        fixture.drains.reconcile(request, inventory, null),
        fixture.drains.reconcile(request, inventory, null),
      ]);
      expect(await fixture.database.select().from(partyTransfers)).toHaveLength(2);

      // A naturally completed party frees exactly one slot after source settlement.
      const ended = running.find(({ party }) => party.id === initial[0].partyId);
      if (!ended) throw new Error('EXPECTED_TEST_DRAIN_PARTY');
      await fixture.database
        .update(parties)
        .set({ status: DatabasePartyStatus.ENDED, endedAt: new Date() })
        .where(eq(parties.id, ended.party.id));
      await fixture.transfers.finishEnded(initial[0].id);
      await ended.store.release(ended.party.id, ended.authority.leaseToken);
      await fixture.database
        .update(partyTransfers)
        .set({ state: PartyTransferState.COMPLETED, sourceSettled: true, terminalAt: sql`clock_timestamp()` })
        .where(eq(partyTransfers.id, initial[0].id));
      await Promise.all([
        fixture.drains.reconcile(request, inventory, null),
        fixture.drains.reconcile(request, inventory, null),
      ]);
      const refilled = await fixture.database.select().from(partyTransfers);
      expect(refilled).toHaveLength(3);
      expect(new Set(refilled.map((transfer) => transfer.partyId)).size).toBe(3);
      expect(await fixture.jobs.fetch(COORDINATION_START_QUEUE, { batchSize: 10 })).toHaveLength(4);
      await fixture.drains.cancel(request);
      await fixture.drains.reconcile(request, inventory, null);
      expect(await fixture.database.select().from(partyTransfers)).toHaveLength(3);
    } finally {
      await fixture.close();
    }
  });

  it.skipIf(!serverUrl)('reconciles while an in-flight transfer settles without foreign-key deadlocks', async () => {
    // Arrange: settlement has the party-local transfer lock before drain inspection.
    const fixture = new NativeWorkerLifecycleFixture();
    let reconciliation: Promise<unknown> | undefined;
    try {
      await fixture.open(serverUrl);
      const source = await fixture.worker();
      const destination = await fixture.worker();
      const { party, store, authority } = await fixture.runningParty(source.id);
      const request = fixture.factory.request({
        operationId: uuidv7(),
        installationId: fixture.installationId,
        workerInstanceId: source.id,
        platformReference: source.platformReference,
      });
      const capacity = fixture.inventory(source.id, destination.id);
      await fixture.drains.begin(request, capacity);
      const [transfer] = await fixture.database.select().from(partyTransfers);
      await fixture.database
        .update(parties)
        .set({ status: DatabasePartyStatus.ENDED, endedAt: new Date() })
        .where(eq(parties.id, party.id));
      await fixture.transfers.finishEnded(transfer.id);
      await store.release(party.id, authority.leaseToken);

      // Act: hold a real transaction at the same two-write settlement boundary.
      // Native FK rechecks after the first write must coexist with the drain's
      // worker/drain locks while it waits for this transfer. Mocks cannot prove this.
      await fixture.database.transaction(async (settlement) => {
        await settlement.select().from(partyTransfers).where(eq(partyTransfers.id, transfer.id)).for('update');
        const {
          rows: [connection],
        } = await settlement.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
        reconciliation = fixture.drains.reconcile(request, capacity, null);
        // Collect immediately so either native deadlock victim is observed.
        void reconciliation.catch(() => undefined);
        await expect.poll(() => fixture.hasConnectionBlockedBy(connection.pid), { timeout: 2000 }).toBe(true);
        await settlement.update(partyTransfers).set({ sourceSettled: true }).where(eq(partyTransfers.id, transfer.id));
        await settlement
          .update(partyTransfers)
          .set({ state: PartyTransferState.COMPLETED, terminalAt: sql`clock_timestamp()` })
          .where(eq(partyTransfers.id, transfer.id));
      });

      // Assert: both transactions finish without retries or weakening referential integrity.
      await expect(reconciliation).resolves.toMatchObject({ state: WorkerDrainState.DRAINING });
      expect(await fixture.transfers.read(transfer.id)).toMatchObject({
        state: PartyTransferState.COMPLETED,
        sourceSettled: true,
      });
    } finally {
      await reconciliation?.catch(() => undefined);
      await fixture.close();
    }
  });

  it.skipIf(!serverUrl)(
    'commits intent and delivery together, deduplicates retries, and fences cancellation against replacement generations',
    async () => {
      // Arrange
      const fixture = new NativeWorkerLifecycleFixture();
      try {
        await fixture.open(serverUrl);
        const source = await fixture.worker();
        const destination = await fixture.worker();
        const { party } = await fixture.party();
        await new DrizzlePartyLockStore(fixture.database, source.id).acquire(party.id, uuidv7(), 60_000);
        const request = fixture.factory.request({
          operationId: uuidv7(),
          installationId: fixture.installationId,
          workerInstanceId: source.id,
          platformReference: source.platformReference,
        });
        const capacity = fixture.inventory(source.id, destination.id);
        // Act + Assert
        const unavailable = vi.spyOn(fixture.jobs, 'send').mockRejectedValueOnce(new Error('QUEUE_UNAVAILABLE'));
        await expect(fixture.drains.begin(request, capacity)).rejects.toThrow('QUEUE_UNAVAILABLE');
        unavailable.mockRestore();
        expect(await fixture.database.select().from(workerDrains)).toHaveLength(0);
        expect((await fixture.workers.read(fixture.installationId, source.id))?.admission).toBe(
          WorkerAdmissionState.SERVING,
        );
        const attempts = await Promise.all([
          fixture.drains.begin(request, capacity),
          fixture.drains.begin(request, capacity),
        ]);
        expect(attempts.every((drain) => drain.state === WorkerDrainState.DRAINING)).toBe(true);
        expect(await fixture.database.select().from(workerDrains)).toHaveLength(1);
        expect(await fixture.database.select().from(partyTransfers)).toHaveLength(1);
        expect(await fixture.jobs.fetch(COORDINATION_START_QUEUE, { batchSize: 10 })).toHaveLength(2);
        const canceled = await fixture.drains.cancel(request);
        expect(canceled.state).toBe(WorkerDrainState.CANCELED);
        expect(await fixture.drains.cancel(request)).toEqual(canceled);
        expect(await fixture.drains.begin(request, capacity)).toEqual(canceled);
        expect((await fixture.workers.read(fixture.installationId, source.id))?.generation).toBe(2);
        await expect(fixture.drains.begin({ ...request, operationId: uuidv7() }, capacity)).rejects.toThrow();
        await expect(
          fixture.drains.cancel({ ...request, platformReference: 'replacement-container' }),
        ).rejects.toThrow();
        // A stale native disappearance cannot retire a rearmed incarnation.
        await expect(fixture.workers.retire(fixture.installationId, source.id, 1)).rejects.toThrow();
        const renewed = { ...request, operationId: uuidv7(), expectedGeneration: 2 };
        await fixture.drains.begin(renewed, capacity);
        await fixture.workers.retire(fixture.installationId, source.id, 2);
        // A proven process loss ends its removal intent without reopening admission or canceling recovery work.
        const remainingCapacity = {
          ...capacity,
          workers: capacity.workers.filter((worker) => worker.workerInstanceId !== source.id),
        };
        expect((await fixture.drains.reconcile(renewed, remainingCapacity, null)).state).toBe(
          WorkerDrainState.CANCELED,
        );
        expect((await fixture.drains.cancel(renewed)).state).toBe(WorkerDrainState.CANCELED);
        expect(
          (
            await fixture.database.select().from(partyTransfers).where(eq(partyTransfers.drainId, renewed.operationId))
          )[0].state,
        ).toBe(PartyTransferState.REQUESTED);
        expect(await fixture.workers.read(fixture.installationId, source.id)).toMatchObject({
          admission: WorkerAdmissionState.RETIRED,
          routeReady: false,
          generation: 2,
        });
        expect((await fixture.workers.listUnsettled(fixture.installationId)).map((worker) => worker.id)).toEqual([
          destination.id,
        ]);
        const nextRemoval = fixture.factory.request({
          operationId: uuidv7(),
          installationId: fixture.installationId,
          workerInstanceId: destination.id,
          platformReference: destination.platformReference,
        });
        const nextCapacity = fixture.inventory(destination.id, source.id);
        // Live room counts lost the failed source's party. Its durable demand still blocks another reduction.
        expect(await fixture.drains.begin(nextRemoval, nextCapacity)).toMatchObject({
          state: WorkerDrainState.DEFERRED,
          deferral: WorkerDrainDeferral.RECOVERY_PENDING,
        });
        // Terminal history must not reserve recovery capacity forever.
        await fixture.database
          .update(parties)
          .set({ status: DatabasePartyStatus.ENDED, endedAt: new Date() })
          .where(eq(parties.id, party.id));
        expect((await fixture.drains.reconcile(nextRemoval, nextCapacity, null)).state).toBe(WorkerDrainState.DRAINING);
      } finally {
        await fixture.close();
      }
    },
  );
});
