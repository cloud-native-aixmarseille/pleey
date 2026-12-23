import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  parties,
  partyOwnership,
  partyParticipants,
  partyTransfers,
  workerDrains,
  workerInstances,
} from '@pleey/backend-database/schema';
import { notInArray, sql } from 'drizzle-orm';
import { PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../../domain/lifecycle/enums/worker-admission-state.js';
import { WorkerDrainState } from '../../domain/lifecycle/enums/worker-drain-state.js';
import { PartyTransferPolicy } from '../../domain/lifecycle/services/party-transfer-policy.js';
import { WorkerDrainPolicy } from '../../domain/lifecycle/services/worker-drain-policy.js';

/** Keep participants and results; restored connection and process identities have no authority. */
export async function invalidateRestoredPartyAuthority(transaction: DatabaseTransaction): Promise<void> {
  await transaction.update(partyOwnership).set({
    workerInstanceId: null,
    leaseToken: null,
    transferId: null,
    generation: sql`${partyOwnership.generation} + 1`,
    expiresAt: sql`clock_timestamp()`,
  });
  await transaction.update(parties).set({
    hostControllerId: null,
    hostControllerGeneration: sql`${parties.hostControllerGeneration} + 1`,
  });
  await transaction.update(partyParticipants).set({
    controllerId: null,
    controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
  });
  await transaction.update(workerInstances).set({ admission: WorkerAdmissionState.RETIRED, routeReady: false });
  await transaction
    .update(workerDrains)
    .set({
      state: WorkerDrainState.CANCELED,
      cancellationRequested: true,
      terminalAt: sql`clock_timestamp()`,
    })
    .where(notInArray(workerDrains.state, [...WorkerDrainPolicy.terminalStates]));
  await transaction
    .update(partyTransfers)
    .set({ state: PartyTransferState.CANCELED, terminalAt: sql`clock_timestamp()` })
    .where(notInArray(partyTransfers.state, [...PartyTransferPolicy.terminalStates]));
}
