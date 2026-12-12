import { randomUUID } from 'node:crypto';
import type { Database } from '@pleey/backend-database/runtime';
import { partyTransfers, workerDrains, workerInstances } from '@pleey/backend-database/schema';
import {
  PartyTransferKind,
  PartyTransferState,
  WorkerAdmissionState,
  WorkerDrainState,
} from '@pleey/backend-parties/lifecycle';

export class RestoredPartyLifecycleFixture {
  async seed(database: Database, installationId: string, partyId: string) {
    const workerId = randomUUID();
    await database.insert(workerInstances).values({
      id: workerId,
      installationId,
      platformReference: 'restored-container',
      processId: 'restored-process',
      releaseId: 'restored-release',
      publicAddress: 'example.test/restored',
      admission: WorkerAdmissionState.SERVING,
      routeReady: true,
    });
    const completedAt = new Date(Date.now() - 60_000);
    const drains = await database
      .insert(workerDrains)
      .values([
        {
          id: randomUUID(),
          installationId,
          workerInstanceId: workerId,
          generation: 1,
          state: WorkerDrainState.COMPLETED,
          terminalAt: completedAt,
        },
        {
          id: randomUUID(),
          installationId,
          workerInstanceId: workerId,
          generation: 2,
          state: WorkerDrainState.DRAINING,
        },
      ])
      .returning();
    const transfers = await database
      .insert(partyTransfers)
      .values([
        {
          id: randomUUID(),
          installationId,
          partyId,
          sourceWorkerInstanceId: workerId,
          sourceGeneration: 1,
          kind: PartyTransferKind.HANDOVER,
          state: PartyTransferState.COMPLETED,
          terminalAt: completedAt,
        },
        {
          id: randomUUID(),
          installationId,
          partyId,
          sourceWorkerInstanceId: workerId,
          sourceGeneration: 2,
          kind: PartyTransferKind.HANDOVER,
          state: PartyTransferState.PREPARED,
        },
      ])
      .returning();
    return {
      workerId,
      completedDrain: drains[0],
      unfinishedDrain: drains[1],
      completedTransfer: transfers[0],
      unfinishedTransfer: transfers[1],
    };
  }
}
