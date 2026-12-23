import type { PartyRole } from '@pleey/domain/party';
import type { PartyTransferKind, PartyTransferState } from '../enums/party-transfer-state.js';

export interface TransferController {
  readonly role: PartyRole.HOST | PartyRole.PLAYER;
  readonly participantId: string | null;
  readonly userId: string;
  readonly controllerId: string;
  readonly controllerGeneration: number;
  readonly proofHash: string;
  readonly attachedControllerId?: string;
  readonly attachmentCommandId?: string;
  readonly ready?: boolean;
}

export interface PartyTransfer {
  readonly id: string;
  readonly installationId: string;
  readonly partyId: string;
  readonly drainId: string | null;
  readonly kind: PartyTransferKind;
  readonly state: PartyTransferState;
  readonly sourceWorkerInstanceId: string | null;
  readonly sourceRoomId: string | null;
  readonly destinationWorkerInstanceId: string | null;
  readonly destinationRoomId: string | null;
  readonly destinationWorkerGeneration: number | null;
  readonly sourceGeneration: number;
  readonly destinationGeneration: number | null;
  readonly previouslyRunning: boolean;
  readonly controllers: readonly TransferController[];
  readonly activatedAtMs: number | null;
  readonly resumeAfterMs: number | null;
  readonly sourceSettled: boolean;
}
