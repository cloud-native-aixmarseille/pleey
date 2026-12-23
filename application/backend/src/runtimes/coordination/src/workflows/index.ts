import {
  type CoordinationWorkflowInput,
  type DrainCoordinationActivities,
  type PartyTransferActivities,
  PartyTransferState,
  WorkerDrainState,
} from '@pleey/backend-parties/lifecycle';
import { continueAsNew, proxyActivities, sleep, workflowInfo } from '@temporalio/workflow';

const drains = proxyActivities<DrainCoordinationActivities>({
  startToCloseTimeout: '1m',
  scheduleToCloseTimeout: '14m',
  retry: { initialInterval: '200ms', maximumInterval: '5s' },
});

export async function drainWorker(input: CoordinationWorkflowInput): Promise<void> {
  for (;;) {
    const drain = await drains.reconcileDrain(input.operation);
    if (drain.state === WorkerDrainState.COMPLETED || drain.state === WorkerDrainState.CANCELED) return;
    if (workflowInfo().continueAsNewSuggested) return await continueAsNew<typeof drainWorker>(input);
    await sleep('250ms');
  }
}

export async function transferParty(input: CoordinationWorkflowInput): Promise<void> {
  const rooms = proxyActivities<PartyTransferActivities>({
    taskQueue: input.preparationTaskQueue,
    startToCloseTimeout: '10s',
    scheduleToCloseTimeout: '14m',
    retry: { initialInterval: '100ms', maximumInterval: '2s' },
  });
  const prepared = await rooms.prepareTransfer(input.operation);
  if (prepared.state === PartyTransferState.CANCELED || prepared.state === PartyTransferState.COMPLETED) return;
  for (;;) {
    await drains.reconcileTransfer(input.operation);
    const transfer = await rooms.advanceTransfer(input.operation);
    if (transfer.state === PartyTransferState.COMPLETED || transfer.state === PartyTransferState.CANCELED) return;
    if (workflowInfo().continueAsNewSuggested) return await continueAsNew<typeof transferParty>(input);
    await sleep('50ms');
  }
}

export async function reconcileParties(installationId: string): Promise<void> {
  await drains.reconcileInstallation(installationId);
}
