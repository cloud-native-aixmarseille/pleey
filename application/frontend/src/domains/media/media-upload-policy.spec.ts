import { MediaProcessingPurpose } from '@pleey/domain/media';
import { describe, expect, it } from 'vitest';
import { MediaUploadPolicy } from './media-upload-policy';

describe('MediaUploadPolicy', () => {
  it.each([
    { purpose: MediaProcessingPurpose.QUESTION, type: 'video/webm', size: 5 * 1024 * 1024, accepted: true },
    { purpose: MediaProcessingPurpose.THEME_ASSET, type: 'video/webm', size: 20, accepted: false },
    { purpose: MediaProcessingPurpose.THEME_ASSET, type: 'image/png', size: 5 * 1024 * 1024, accepted: true },
    { purpose: MediaProcessingPurpose.QUESTION, type: 'image/png', size: 5 * 1024 * 1024 + 1, accepted: false },
    { purpose: MediaProcessingPurpose.QUESTION, type: 'image/svg+xml', size: 20, accepted: false },
    { purpose: MediaProcessingPurpose.QUESTION, type: 'image/png', size: 0, accepted: false },
  ])('checks $purpose/$type/$size before uploading', ({ purpose, type, size, accepted }) => {
    // Arrange
    const policy = new MediaUploadPolicy();
    // Act + Assert
    expect(policy.accepts(purpose, { type, size })).toBe(accepted);
  });
});
