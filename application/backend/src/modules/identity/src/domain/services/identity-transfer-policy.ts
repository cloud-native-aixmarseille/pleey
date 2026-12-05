import { IdentityTransferChoice, IdentityTransferConflictKind, IdentityTransferState } from '@pleey/domain/identity';
import {
  IdentityTransferActionKind,
  type IdentityTransferView,
  type TransferConflict,
  type TransferConsent,
  type TransferParticipation,
} from '../types/identity-transfer.js';

export class IdentityTransferPolicy {
  static readonly protectedStates = [
    IdentityTransferState.PREPARED,
    IdentityTransferState.VERIFIED,
    IdentityTransferState.APPLYING,
    IdentityTransferState.NEEDS_DECISION,
  ];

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
    if (!source) return { state: IdentityTransferState.COMPLETED, consent: view.consent, action: null };
    const conflict = this.conflict(source, targets);
    if (conflict && !this.permits(view.consent, conflict))
      return {
        state: IdentityTransferState.NEEDS_DECISION,
        consent: { conflict, choice: null },
        action: null,
      };
    return {
      state: IdentityTransferState.APPLYING,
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
