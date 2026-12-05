import { describe, expect, it } from 'vitest';
import { GuestRetirementFixture } from '../../test-utils/fixtures/unit/guest-retirement.fixture.js';
import { GuestRetirementPolicy } from './guest-retirement-policy.js';

describe('GuestRetirementPolicy', () => {
  const fixture = new GuestRetirementFixture();
  const policy = new GuestRetirementPolicy();
  it('starts eligibility at the one-hour boundary', () => {
    // Arrange + Act + Assert
    expect(policy.eligible(fixture.facts({ nowMs: GuestRetirementPolicy.graceMs - 1 }))).toBe(false);
    expect(policy.eligible(fixture.facts())).toBe(true);
  });
  it.each([
    { anonymous: false },
    { deleted: true },
    { protectedTransfer: true, activeSession: false },
    { activeOrRecentParty: true },
  ])('protects retained identities: %s', (overrides) => {
    // Arrange + Act + Assert
    expect(policy.eligible(fixture.facts(overrides))).toBe(false);
  });
  it('permits expired-session cleanup through the live-party departure boundary', () => {
    // Arrange + Act + Assert
    expect(policy.eligible(fixture.facts({ activeSession: false, activeOrRecentParty: true }))).toBe(true);
  });
});
