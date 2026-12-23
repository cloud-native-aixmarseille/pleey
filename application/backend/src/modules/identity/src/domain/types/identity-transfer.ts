import {
  IdentityTransferChoice,
  IdentityTransferConflictKind,
  IdentityTransferEffectKind,
  type IdentityTransferState,
} from '@pleey/domain/identity';

export interface IdentityAuthority {
  readonly userId: string;
  readonly sessionId: string;
}

export interface TransferParticipation {
  readonly id: string;
  readonly partyId: string;
  readonly activePlayerClaim: boolean;
  readonly controllerGeneration: number;
}

export interface TransferConflict {
  readonly kind: IdentityTransferConflictKind;
  readonly source: TransferParticipation;
  readonly target: TransferParticipation;
}

export interface TransferConsent {
  readonly conflict: TransferConflict;
  readonly choice: IdentityTransferChoice.KEEP_ACCOUNT | IdentityTransferChoice.LEAVE_OTHER_PARTY | null;
}

export interface TransferEffect {
  readonly kind: IdentityTransferEffectKind;
  readonly participantId: string;
  readonly partyId: string;
}

export interface IdentityTransferView {
  readonly id: string;
  readonly state: IdentityTransferState;
  readonly generation: number;
  readonly expiresAt: Date;
  readonly consent: TransferConsent | null;
  readonly committedEffects: readonly TransferEffect[];
}

export interface VerifiedIdentityTransfer {
  readonly intentId: string;
  readonly source: IdentityAuthority;
  readonly target: IdentityAuthority;
}

export enum IdentityTransferActionKind {
  TRANSFER = 'TRANSFER',
  KEEP_ACCOUNT = 'KEEP_ACCOUNT',
  LEAVE_OTHER_PARTY = 'LEAVE_OTHER_PARTY',
}

export interface IdentityTransferAction {
  readonly transferId: string;
  readonly generation: number;
  readonly sourceUserId: string;
  readonly targetUserId: string;
  readonly kind: IdentityTransferActionKind;
  readonly source: TransferParticipation;
  readonly target: TransferParticipation | null;
}
