import { GameErrorCode } from '@pleey/domain/errors';
import { describe, expect, it } from 'vitest';
import { PartyPasswordFixture } from '../../../test-utils/fixtures/party-password.fixture.js';

describe('ReplacePartyPasswordUseCase', () => {
  it('keeps hashing and replay verification outside the party lane and rejects mismatched retries', async () => {
    // Arrange
    const fixture = new PartyPasswordFixture();
    const hash = Promise.withResolvers<string>();
    const comparison = Promise.withResolvers<boolean>();
    const comparing = Promise.withResolvers<void>();
    fixture.passwords.hash.mockReturnValue(hash.promise);
    fixture.passwords.compare.mockImplementation(() => {
      comparing.resolve();
      return comparison.promise;
    });

    // Act + Assert
    const replacement = fixture.useCase.execute(fixture.command, fixture.lane, 'different-password');
    const rejected = expect(replacement).rejects.toThrow(GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    try {
      await expect(fixture.lane.run(async () => 'answer accepted during hashing')).resolves.toBe(
        'answer accepted during hashing',
      );
      hash.resolve('synthetic-new-salted-verifier');
      await comparing.promise;
      await expect(fixture.lane.run(async () => 'answer accepted during verification')).resolves.toBe(
        'answer accepted during verification',
      );
      comparison.resolve(false);
      await rejected;
      expect(fixture.persistence.replay).not.toHaveBeenCalled();
    } finally {
      hash.resolve('synthetic-new-salted-verifier');
      comparison.resolve(false);
      await replacement.catch(() => {});
      await fixture.lane.close();
    }
  });

  it('rejects invalid normalized passwords before accepting a command', async () => {
    // Arrange
    const fixture = new PartyPasswordFixture();
    fixture.passwords.isValidPassword.mockReturnValue(false);

    // Act + Assert
    try {
      await expect(fixture.useCase.execute(fixture.command, fixture.lane, '      ')).rejects.toThrow(
        GameErrorCode.VALIDATION_FAILED,
      );
      expect(fixture.persistence.replace).not.toHaveBeenCalled();
    } finally {
      await fixture.lane.close();
    }
  });
});
