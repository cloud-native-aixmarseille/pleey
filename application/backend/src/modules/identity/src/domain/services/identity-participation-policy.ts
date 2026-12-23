import { createDomainError } from '@pleey/backend-primitives/errors';
import { GameErrorCode } from '@pleey/domain/errors';
import { IdentityTransferState } from '@pleey/domain/identity';
import type { ExpiringParticipation } from '../types/guest-retirement.js';
import { type IdentityTransferAction, type IdentityTransferView } from '../types/identity-transfer.js';
import { IdentityTransferPolicy } from './identity-transfer-policy.js';

interface Participant {
  readonly id: string;
  readonly partyId: string;
  readonly userId: string | null;
  readonly status: string;
  readonly activePlayerClaim: boolean;
  readonly controllerGeneration: number;
}
export class IdentityParticipationPolicy {
  constructor(private readonly transfers: IdentityTransferPolicy) {}
  provesTransfer(
    operation: IdentityTransferAction,
    intent: { readonly sourceIdentityId: string; readonly targetUserId: string | null },
  ): boolean {
    return intent.sourceIdentityId === operation.sourceUserId && intent.targetUserId === operation.targetUserId;
  }
  assertExpiration(
    operation: ExpiringParticipation,
    anonymous: boolean,
    intent: { readonly operationId: string; readonly generation: number } | undefined,
    protectedTransfer: boolean,
  ): void {
    if (
      !anonymous ||
      !intent ||
      intent.operationId !== operation.operationId ||
      intent.generation !== operation.generation
    )
      this.unavailable('GUEST_RETIREMENT_AUTHORITY_CHANGED');
    if (protectedTransfer) this.unavailable('GUEST_RETIREMENT_TRANSFER_PROTECTED');
  }

  assertTransferAuthority(
    operation: IdentityTransferAction,
    intent: {
      readonly generation: number;
      readonly state: IdentityTransferState;
      readonly expiresAt: Date;
      readonly verifiedAt: Date | null;
      readonly targetSessionId: string | null;
    },
    source: { readonly isAnonymous: boolean } | undefined,
    target: { readonly isAnonymous: boolean; readonly banned: boolean; readonly deletedAt: Date | null } | undefined,
    retiring: boolean,
    nowMs: number,
  ): void {
    if (
      intent.generation !== operation.generation ||
      ![IdentityTransferState.VERIFIED, IdentityTransferState.APPLYING].includes(intent.state) ||
      intent.expiresAt.getTime() <= nowMs ||
      !intent.verifiedAt ||
      !intent.targetSessionId ||
      !source?.isAnonymous ||
      !target ||
      target.isAnonymous ||
      target.banned ||
      target.deletedAt
    )
      this.unavailable('IDENTITY_TRANSFER_AUTHORITY_CHANGED');
    if (retiring) this.unavailable('IDENTITY_RETIRED');
  }

  assertDecision(
    operation: IdentityTransferAction,
    view: IdentityTransferView,
    source: Participant | undefined,
    targets: readonly Participant[],
  ): void {
    if (!source) this.unavailable('IDENTITY_TRANSFER_PARTICIPATION_CHANGED');
    const conflict = this.transfers.conflict(source, targets);
    const kind = this.transfers.actionKind(conflict);
    if (
      kind !== operation.kind ||
      (conflict && (!this.transfers.permits(view.consent, conflict) || conflict.target.id !== operation.target?.id))
    )
      this.unavailable('IDENTITY_TRANSFER_DECISION_CHANGED');
  }
  private unavailable(reason: string): never {
    throw createDomainError(
      { code: GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE, messageKey: 'game.errors.partyCommandNotAvailable' },
      { reason },
    );
  }
}
