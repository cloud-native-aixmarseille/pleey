import type { PartySourceSettlement } from '../../../domain/lifecycle/entities/party-source-settlement.js';
import type { PartyTransfer, TransferController } from '../../../domain/lifecycle/entities/party-transfer.js';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PlayedPartyContent } from '../../../domain/shared/entities/played-party-content.js';

export interface PreparedPartyDestination {
  readonly operationId: string;
  readonly workerInstanceId: string;
  readonly workerGeneration: number;
  readonly roomId: string;
  readonly sourceRoomId: string | null;
}

export abstract class PartyTransferPersistence {
  abstract read(operationId: string): Promise<PartyTransfer | null>;
  abstract content(operationId: string): Promise<PlayedPartyContent | null>;
  abstract prepare(input: PreparedPartyDestination): Promise<PartyTransfer>;
  abstract finishEnded(operationId: string): Promise<PartyTransfer>;
  abstract reconcilePreparation(operationId: string): Promise<void>;
  abstract mayDiscardPreparation(operationId: string, workerInstanceId: string, roomId: string): Promise<boolean>;
  abstract recover(operationId: string): Promise<PartyTransfer>;
  abstract cutover(
    operationId: string,
    authority: PartyAuthority,
    controllers: readonly TransferController[],
  ): Promise<PartyTransfer>;
  abstract activate(operationId: string, authority: PartyAuthority): Promise<PartyTransfer>;
  abstract resume(operationId: string, authority: PartyAuthority): Promise<PartyTransfer>;
  abstract authorizeSourceDisposal(input: Omit<PartySourceSettlement, 'settled'>): Promise<void>;
  abstract observeSourceSettlement(input: PartySourceSettlement): Promise<PartyTransfer>;
  abstract retainSource(operationId: string, authority: PartyAuthority): Promise<void>;
}
