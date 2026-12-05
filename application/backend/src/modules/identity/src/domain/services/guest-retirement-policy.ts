export interface GuestRetirementFacts {
  readonly anonymous: boolean;
  readonly deleted: boolean;
  readonly createdAtMs: number;
  readonly nowMs: number;
  readonly protectedTransfer: boolean;
  readonly activeSession: boolean;
  readonly activeOrRecentParty: boolean;
}

export class GuestRetirementPolicy {
  static readonly graceMs = 3_600_000;

  assertAnonymous(anonymous: boolean): void {
    if (!anonymous) throw new GuestRetirementError(GuestRetirementErrorCode.REGISTERED_IDENTITY);
  }
  assertNoProtectedTransfer(protectedTransfer: boolean): void {
    if (protectedTransfer) throw new GuestRetirementError(GuestRetirementErrorCode.PROTECTED_TRANSFER);
  }
  assertNoAccountOwnership(facts: {
    readonly credentials: boolean;
    readonly hostedParties: boolean;
    readonly memberships: boolean;
  }): void {
    if (facts.credentials || facts.hostedParties || facts.memberships)
      throw new GuestRetirementError(GuestRetirementErrorCode.ACCOUNT_OWNERSHIP);
  }
  assertReleased(hasParticipation: boolean): void {
    if (hasParticipation) throw new GuestRetirementError(GuestRetirementErrorCode.PARTICIPATION_PENDING);
  }

  eligible(facts: GuestRetirementFacts): boolean {
    if (
      !facts.anonymous ||
      facts.deleted ||
      facts.protectedTransfer ||
      facts.nowMs - facts.createdAtMs < GuestRetirementPolicy.graceMs
    )
      return false;
    return !facts.activeSession || !facts.activeOrRecentParty;
  }
}

import { GuestRetirementErrorCode } from '../enums/guest-retirement-error-code.js';
import { GuestRetirementError } from '../errors/guest-retirement.error.js';
