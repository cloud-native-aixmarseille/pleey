import { MediaProcessingPurpose } from '@pleey/domain/media';
import { describe, expect, it, vi } from 'vitest';
import { MediaSubmissionFixtureFactory } from '../../../test-utils/fixtures/media-submission-fixture-factory';

describe('MediaProcessingFacade', () => {
  it('keeps an uncertain identity immutable and separates account, editor and target scopes', () => {
    // Arrange
    const fixture = new MediaSubmissionFixtureFactory().create();
    const target = fixture.pending.target;
    // Act
    const pending = fixture.recovery.begin('owner', 'editor', target, 'first.png');
    const retried = fixture.recovery.begin('owner', 'editor', target, 'different.png');
    // Assert
    expect(retried).toEqual(pending);
    expect(fixture.submissions.createIdentifier).toHaveBeenCalledOnce();
    expect(fixture.recovery.pending('other', 'editor', target)).toBeNull();
    expect(fixture.recovery.pending('owner', 'another-editor', target)).toBeNull();
    expect(
      fixture.recovery.pending('owner', 'editor', {
        purpose: MediaProcessingPurpose.THEME_ASSET,
        organizationId: 'other',
      }),
    ).toBeNull();
    fixture.recovery.forget('owner', 'editor', target, 'stale-id');
    expect(fixture.recovery.pending('owner', 'editor', target)).toEqual(pending);
  });
  it('does not send when browser persistence rejects the request identity', () => {
    // Arrange
    const fixture = new MediaSubmissionFixtureFactory().create();
    vi.mocked(fixture.storage.setItem).mockImplementation(() => {
      throw new Error('STORAGE_BLOCKED');
    });
    // Act + Assert
    expect(() => fixture.recovery.begin('owner', 'editor', fixture.pending.target, 'file.png')).toThrow(
      'STORAGE_BLOCKED',
    );
    expect(fixture.submissions.submit).not.toHaveBeenCalled();
  });
});
