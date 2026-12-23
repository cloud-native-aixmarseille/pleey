import { IdentityTransferChoice, IdentityTransferConflictKind, IdentityTransferState } from '@pleey/domain/identity';
import { IdentityTransferErrorCode } from '../enums/identity-transfer-error-code.js';
import { IdentityTransferError } from '../errors/identity-transfer.error.js';
import {
  type IdentityAuthority,
  IdentityTransferActionKind,
  type IdentityTransferView,
  type TransferConflict,
  type TransferConsent,
  type TransferParticipation,
  type VerifiedIdentityTransfer,
} from '../types/identity-transfer.js';

export class IdentityTransferPolicy {
  static readonly preparationLifetimeMs = 3_600_000;
  static readonly verifiedLifetimeMs = 86_400_000;
  static readonly terminalRetentionMs = 30 * 86_400_000;
  static readonly applyingStates = [IdentityTransferState.VERIFIED, IdentityTransferState.APPLYING];
  static readonly protectedStates = [
    IdentityTransferState.PREPARED,
    IdentityTransferState.VERIFIED,
    IdentityTransferState.APPLYING,
    IdentityTransferState.NEEDS_DECISION,
  ];

  prepare(
    authority: IdentityAuthority,
    source: { readonly isAnonymous: boolean } | undefined,
    existing: { readonly sourceUserId: string | null; readonly sourceSessionId: string } | undefined,
    alreadyActive: boolean,
  ): void {
    if (!source?.isAnonymous) throw new IdentityTransferError(IdentityTransferErrorCode.GUEST_SOURCE_REQUIRED);
    if (existing) {
      if (existing.sourceUserId !== authority.userId || existing.sourceSessionId !== authority.sessionId)
        throw new IdentityTransferError(IdentityTransferErrorCode.CONFLICT);
      return;
    }
    if (alreadyActive) throw new IdentityTransferError(IdentityTransferErrorCode.ALREADY_ACTIVE);
  }

  verify(
    proof: VerifiedIdentityTransfer,
    intent:
      | {
          readonly sourceUserId: string | null;
          readonly sourceSessionId: string;
          readonly targetUserId: string | null;
          readonly state: IdentityTransferState;
        }
      | undefined,
    target: { readonly anonymous: boolean } | undefined,
  ): boolean {
    if (
      !intent ||
      intent.sourceUserId !== proof.source.userId ||
      intent.sourceSessionId !== proof.source.sessionId ||
      (intent.targetUserId !== null && intent.targetUserId !== proof.target.userId)
    )
      throw new IdentityTransferError(IdentityTransferErrorCode.CONFLICT);
    if (!target || target.anonymous || proof.source.userId === proof.target.userId)
      throw new IdentityTransferError(IdentityTransferErrorCode.REGISTERED_TARGET_REQUIRED);
    if (intent.state === IdentityTransferState.PREPARED) return true;
    if (
      [
        ...IdentityTransferPolicy.applyingStates,
        IdentityTransferState.NEEDS_DECISION,
        IdentityTransferState.COMPLETED,
      ].includes(intent.state)
    )
      return false;
    throw new IdentityTransferError(IdentityTransferErrorCode.EXPIRED);
  }

  assertIdentities(
    source: { readonly isAnonymous: boolean } | undefined,
    target: { readonly isAnonymous: boolean; readonly banned: boolean; readonly deletedAt: Date | null } | undefined,
    retiring: boolean,
  ): void {
    if (!source?.isAnonymous || !target || target.isAnonymous || target.banned || target.deletedAt)
      throw new IdentityTransferError(IdentityTransferErrorCode.AUTHORITY_LOST);
    if (retiring) throw new IdentityTransferError(IdentityTransferErrorCode.IDENTITY_RETIRED);
  }

  assertReader(userId: string, sourceId: string | null, targetId: string | null): void {
    if (userId !== sourceId && userId !== targetId)
      throw new IdentityTransferError(IdentityTransferErrorCode.UNAUTHORIZED);
  }

  decide(view: IdentityTransferView, generation: number, choice: IdentityTransferChoice) {
    if (view.generation !== generation || !IdentityTransferPolicy.protectedStates.includes(view.state)) return null;
    if (choice === IdentityTransferChoice.CANCEL)
      return {
        state: view.committedEffects.length ? IdentityTransferState.CANCELLED_PARTIAL : IdentityTransferState.CANCELLED,
        consent: view.consent,
        terminal: true,
      };
    if (
      view.state !== IdentityTransferState.NEEDS_DECISION ||
      !view.consent ||
      !this.permits({ ...view.consent, choice }, view.consent.conflict)
    )
      return null;
    return { state: IdentityTransferState.APPLYING, consent: { ...view.consent, choice }, terminal: false };
  }

  expiration(view: IdentityTransferView) {
    if (!IdentityTransferPolicy.protectedStates.includes(view.state)) return null;
    return view.committedEffects.length ? IdentityTransferState.EXPIRED_PARTIAL : IdentityTransferState.EXPIRED;
  }

  next(view: IdentityTransferView, source: TransferParticipation | null, targets: readonly TransferParticipation[]) {
    if (!source)
      return {
        state: IdentityTransferState.COMPLETED,
        consent: view.consent,
        action: null,
        terminal: true,
        generation: view.generation,
      };
    const conflict = this.conflict(source, targets);
    if (conflict && !this.permits(view.consent, conflict))
      return {
        state: IdentityTransferState.NEEDS_DECISION,
        terminal: false,
        generation: view.generation + 1,
        consent: { conflict, choice: null },
        action: null,
      };
    return {
      state: IdentityTransferState.APPLYING,
      terminal: false,
      generation: view.generation,
      consent: view.consent,
      action: { kind: this.actionKind(conflict), source: this.snapshot(source), target: conflict?.target ?? null },
    };
  }

  actionKind(conflict: TransferConflict | null): IdentityTransferActionKind {
    if (!conflict) return IdentityTransferActionKind.TRANSFER;
    return conflict.kind === IdentityTransferConflictKind.SAME_PARTY
      ? IdentityTransferActionKind.KEEP_ACCOUNT
      : IdentityTransferActionKind.LEAVE_OTHER_PARTY;
  }

  conflict(
    source: TransferParticipation,
    targetParticipations: readonly TransferParticipation[],
  ): TransferConflict | null {
    const sameParty = targetParticipations.find((target) => target.partyId === source.partyId);
    if (sameParty)
      return {
        kind: IdentityTransferConflictKind.SAME_PARTY,
        source: this.snapshot(source),
        target: this.snapshot(sameParty),
      };
    const otherActive = source.activePlayerClaim && targetParticipations.find((target) => target.activePlayerClaim);
    return otherActive
      ? {
          kind: IdentityTransferConflictKind.OTHER_ACTIVE_PARTY,
          source: this.snapshot(source),
          target: this.snapshot(otherActive),
        }
      : null;
  }

  sameConflict(left: TransferConflict, right: TransferConflict): boolean {
    return (
      left.kind === right.kind &&
      this.sameParticipation(left.source, right.source) &&
      this.sameParticipation(left.target, right.target)
    );
  }

  permits(consent: TransferConsent | null, conflict: TransferConflict): boolean {
    return (
      consent !== null &&
      this.sameConflict(consent.conflict, conflict) &&
      consent.choice ===
        (conflict.kind === IdentityTransferConflictKind.SAME_PARTY
          ? IdentityTransferChoice.KEEP_ACCOUNT
          : IdentityTransferChoice.LEAVE_OTHER_PARTY)
    );
  }

  private sameParticipation(left: TransferParticipation, right: TransferParticipation): boolean {
    return (
      left.id === right.id &&
      left.partyId === right.partyId &&
      left.activePlayerClaim === right.activePlayerClaim &&
      left.controllerGeneration === right.controllerGeneration
    );
  }

  private snapshot(participation: TransferParticipation): TransferParticipation {
    return {
      id: participation.id,
      partyId: participation.partyId,
      activePlayerClaim: participation.activePlayerClaim,
      controllerGeneration: participation.controllerGeneration,
    };
  }
}
