import type { PartySourceSettlement } from '../../../domain/lifecycle/entities/party-source-settlement.js';
import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';

export abstract class PartySourceControl {
  /** Stop the exact former execution and observe actual resource settlement or verified platform absence. */
  abstract settle(transfer: PartyTransfer): Promise<PartySourceSettlement>;
}
