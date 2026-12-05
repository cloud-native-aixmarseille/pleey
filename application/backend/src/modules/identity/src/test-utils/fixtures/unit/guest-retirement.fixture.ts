import { type GuestRetirementFacts, GuestRetirementPolicy } from '../../../domain/services/guest-retirement-policy.js';

export class GuestRetirementFixture {
  facts(overrides: Partial<GuestRetirementFacts> = {}): GuestRetirementFacts {
    return {
      anonymous: true,
      deleted: false,
      createdAtMs: 0,
      nowMs: GuestRetirementPolicy.graceMs,
      protectedTransfer: false,
      activeSession: true,
      activeOrRecentParty: false,
      ...overrides,
    };
  }
}
