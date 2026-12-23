import { SHARED_QUESTION_MEDIA_POLICY } from '@pleey/domain/game';
import { THEME_ASSET_POLICY } from '@pleey/domain/theme';
import { describe, expect, it } from 'vitest';
import { MediaUploadPolicy } from './media-upload-policy';

describe('MediaUploadPolicy', () => {
  it.each([
    { requirements: SHARED_QUESTION_MEDIA_POLICY, type: 'video/webm', size: 5 * 1024 * 1024, accepted: true },
    { requirements: THEME_ASSET_POLICY, type: 'video/webm', size: 20, accepted: false },
    { requirements: THEME_ASSET_POLICY, type: 'image/png', size: 5 * 1024 * 1024, accepted: true },
    { requirements: SHARED_QUESTION_MEDIA_POLICY, type: 'image/png', size: 5 * 1024 * 1024 + 1, accepted: false },
    { requirements: SHARED_QUESTION_MEDIA_POLICY, type: 'image/svg+xml', size: 20, accepted: false },
    { requirements: SHARED_QUESTION_MEDIA_POLICY, type: 'image/png', size: 0, accepted: false },
  ])('checks $type/$size before uploading', ({ requirements, type, size, accepted }) => {
    // Arrange
    const policy = new MediaUploadPolicy();
    // Act + Assert
    expect(policy.accepts(requirements, { type, size })).toBe(accepted);
  });
});
