import { PartyTransferState } from '../enums/party-transfer-state.js';
import { WorkerDrainState } from '../enums/worker-drain-state.js';

export class CoordinationDeliveryPolicy {
  terminal(state: WorkerDrainState | PartyTransferState): boolean {
    return state === WorkerDrainState.CANCELED || state === WorkerDrainState.COMPLETED;
  }
}
