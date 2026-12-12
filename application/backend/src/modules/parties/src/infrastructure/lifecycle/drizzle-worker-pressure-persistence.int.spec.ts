import { partyTransfers } from '@pleey/backend-database/schema';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { WorkerDrainDeferral, WorkerDrainState } from '../../domain/lifecycle/enums/worker-drain-state.js';
import { NativeWorkerLifecycleFixture } from '../../test-utils/fixtures/integration/native-worker-lifecycle-fixture.js';
import { coordinationStartQueue } from './coordination-start-queue.js';

const databaseUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('DrizzleWorkerPressurePersistence', () => {
  it('accepts one selective move atomically and defers a competing drain', async () => {
    // Arrange + Act + Assert
    const fixture = await new NativeWorkerLifecycleFixture().open(databaseUrl);
    try {
      const source = await fixture.worker();
      const destination = await fixture.worker();
      const first = await fixture.runningParty(source.id);
      const second = await fixture.runningParty(source.id);
      const capacity = fixture.factory.pressureCapacity({
        observedAtMs: Date.now(),
        workers: [
          {
            ...fixture.factory.pressureCapacity().workers[0],
            workerInstanceId: source.id,
            rooms: [
              { partyId: first.party.id, roomId: 'first-room', connections: 300 },
              { partyId: second.party.id, roomId: 'second-room', connections: 150 },
            ],
          },
          {
            ...fixture.factory.pressureCapacity().workers[1],
            workerInstanceId: destination.id,
            parties: 0,
            connections: 0,
            rooms: [],
          },
        ],
      });
      // Act + Assert
      const accepted = await Promise.all([
        fixture.pressure.request(fixture.installationId, capacity, [source.id]),
        fixture.pressure.request(fixture.installationId, capacity, [source.id]),
      ]);
      expect(accepted.filter(Boolean)).toHaveLength(1);
      expect(
        await fixture.database
          .select()
          .from(partyTransfers)
          .where(eq(partyTransfers.installationId, fixture.installationId)),
      ).toHaveLength(1);
      expect(await fixture.jobs.getQueueStats(coordinationStartQueue.name)).toMatchObject([{ queuedCount: 1 }]);
      const drain = await fixture.drains.begin(
        {
          installationId: fixture.installationId,
          workerInstanceId: source.id,
          platformReference: source.platformReference,
          expectedGeneration: source.generation,
          operationId: uuidv7(),
        },
        capacity,
      );
      expect(drain).toMatchObject({
        state: WorkerDrainState.DEFERRED,
        deferral: WorkerDrainDeferral.TRANSFERS_PENDING,
      });
      const transfer = accepted.find((record) => record !== null);
      if (!transfer) throw new Error('EXPECTED_PRESSURE_TRANSFER');
      await fixture.transfers.reconcilePreparation(transfer.id);
      expect((await fixture.transfers.read(transfer.id))?.state).toBe(PartyTransferState.CANCELED);
    } finally {
      await fixture.close();
    }
  });
});
