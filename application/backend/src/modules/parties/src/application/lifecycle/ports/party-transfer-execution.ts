import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';

export abstract class PartyTransferExecution {
  abstract prepare(transfer: PartyTransfer): Promise<void>;
  abstract cutover(transfer: PartyTransfer): Promise<void>;
  abstract activate(transfer: PartyTransfer): Promise<void>;
  /** Prompt native reconnect after activation; durable source settlement remains independently required. */
  abstract disconnectSource(transfer: PartyTransfer): Promise<void>;
  abstract resume(transfer: PartyTransfer): Promise<void>;
  abstract discardPreparation(transfer: PartyTransfer): Promise<void>;
}
