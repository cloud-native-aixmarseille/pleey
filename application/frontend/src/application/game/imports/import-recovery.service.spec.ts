import { describe, expect, it, vi } from 'vitest';
import { ImportSubmissionFixtureFactory } from '../../../test-utils/fixtures/import-submission-fixture-factory';
import { ImportRecoveryService } from './import-recovery.service';
import { ImportSubmissionIdentifier } from './import-submission-identifier';

describe('ImportRecoveryService', () => {
  it('recovers the same immutable identity after reload and separates accounts', () => {
    // Arrange
    const fixture = new ImportSubmissionFixtureFactory().create();
    const { pending } = fixture;
    // Act
    const first = fixture.recovery.begin('account-one', pending.projectId, pending);
    const restored = new ImportRecoveryService(fixture.storage, fixture.submissions, new ImportSubmissionIdentifier());
    const retry = restored.begin('account-one', pending.projectId, { ...pending, title: 'Changed form' });
    // Assert
    expect(retry).toEqual(first);
    expect(fixture.submissions.createIdentifier).toHaveBeenCalledTimes(1);
    expect(restored.pending('account-two', pending.projectId)).toBeNull();
    restored.forget('account-one', pending.projectId, 'older-id');
    expect(restored.pending('account-one', pending.projectId)).toEqual(first);
    restored.forget('account-one', pending.projectId, first.id);
    expect(restored.pending('account-one', pending.projectId)).toBeNull();
  });
  it('fails before submission when its durable browser hint cannot be saved', () => {
    // Arrange
    const fixture = new ImportSubmissionFixtureFactory().create();
    vi.mocked(fixture.storage.setItem).mockImplementation(() => {
      throw new Error('STORAGE_BLOCKED');
    });
    // Act + Assert
    expect(() => fixture.recovery.begin('account-one', fixture.pending.projectId, fixture.pending)).toThrow(
      'STORAGE_BLOCKED',
    );
    expect(fixture.submissions.submit).not.toHaveBeenCalled();
  });
});
