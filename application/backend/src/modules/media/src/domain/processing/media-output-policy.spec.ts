import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { describe, expect, it } from 'vitest';
import { MediaOutputPolicyFixture } from '../../test-utils/fixtures/media-output-policy.fixture.js';
import { MediaOutputPolicy } from './media-output-policy.js';

describe('MediaOutputPolicy', () => {
  it('accepts a valid result at the supplied publication limit', () => {
    // Arrange
    const fixture = new MediaOutputPolicyFixture();
    const policy = new MediaOutputPolicy();
    // Act + Assert
    expect(() => policy.assert(fixture.profile, fixture.output())).not.toThrow();
  });
  it.each([
    { reason: 'over the supplied storage budget', output: { size: 129 } },
    { reason: 'a format disabled by the owner', output: { contentType: 'audio/mpeg' } },
    { reason: 'invalid image dimensions', output: { width: 0 } },
  ])('rejects a decoder result with $reason', ({ output }) => {
    // Arrange
    const fixture = new MediaOutputPolicyFixture();
    const policy = new MediaOutputPolicy();
    // Act + Assert
    expect(() => policy.assert(fixture.profile, fixture.output(output))).toThrow(
      MediaProcessingErrorCode.INVALID_INPUT,
    );
  });
});
