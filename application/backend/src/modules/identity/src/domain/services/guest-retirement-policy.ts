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
