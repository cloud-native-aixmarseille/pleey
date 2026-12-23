import { GameErrorCode } from '@pleey/domain/errors';
import { PartyStatus } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { PartyAdmissionFixture } from '../../../test-utils/fixtures/party-admission.fixture.js';
import { GuestUsernameRequiredError } from '../../errors/guest-username-required.error.js';
import { PartyAdmissionPolicy } from './party-admission-policy.js';

describe('PartyAdmissionPolicy', () => {
  const fixture = new PartyAdmissionFixture();
  const policy = new PartyAdmissionPolicy();
  it.each([PartyStatus.ACTIVE, PartyStatus.PAUSED])(
    'requires explicit late-join permission in a %s party',
    (partyStatus) => {
      // Arrange
      const facts = fixture.facts({ partyStatus });
      // Act + Assert
      expect(() =>
        policy.assertNewPlayer({ ...facts, settings: { ...facts.settings, allowJoiningAfterStart: false } }),
      ).toThrow(GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
      expect(() =>
        policy.assertNewPlayer({ ...facts, settings: { ...facts.settings, allowJoiningAfterStart: true } }),
      ).not.toThrow();
    },
  );
  it.each([{ partyStatus: PartyStatus.ENDED }, { hostIsPlayer: true }, { passwordResetRequired: true }])(
    'rejects unavailable admission even with late joins enabled: %s',
    (overrides) => {
      // Arrange
      const facts = fixture.facts(overrides);
      // Act + Assert
      expect(() =>
        policy.assertNewPlayer({ ...facts, settings: { ...facts.settings, allowJoiningAfterStart: true } }),
      ).toThrow(GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    },
  );
  it('rejects a whitespace-only guest name', () => {
    // Arrange + Act + Assert
    expect(() => policy.assertNewPlayer(fixture.facts({ displayName: ' \t ' }))).toThrow(GuestUsernameRequiredError);
  });
});
