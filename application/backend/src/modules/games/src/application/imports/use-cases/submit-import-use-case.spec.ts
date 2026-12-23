import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { CapabilityErrorCode } from '@pleey/domain/capabilities';
import { describe, expect, it } from 'vitest';
import { ImportSubmissionErrorCode } from '../../../domain/imports/enums/import-submission-error-code.enum.js';
import { ImportProcessingFixture } from '../../../test-utils/fixtures/unit/import-processing.fixture.js';

describe('SubmitImportUseCase', () => {
  it('rejects disabled imports before storing input', async () => {
    // Arrange
    const fixture = new ImportProcessingFixture();
    // Act + Assert
    await expect(fixture.submit(false).execute(fixture.submission, fixture.upload())).rejects.toThrow(
      CapabilityErrorCode.DISABLED,
    );
    expect(fixture.inputs.stage).not.toHaveBeenCalled();
  });
  it('rejects revoked project access before storing input', async () => {
    // Arrange
    const fixture = new ImportProcessingFixture();
    fixture.access.assertCanManageProject.mockRejectedValue(new Error('ACCESS_DENIED'));
    // Act + Assert
    await expect(fixture.submit().execute(fixture.submission, fixture.upload())).rejects.toThrow('ACCESS_DENIED');
    expect(fixture.inputs.stage).not.toHaveBeenCalled();
  });
  it('does not reveal a receipt to another account, even in the same project', async () => {
    // Arrange
    const fixture = new ImportProcessingFixture();
    // Act + Assert
    await expect(fixture.inspect().execute(fixture.submission.id, backendTestIdentifiers.user(2))).rejects.toThrow(
      ImportSubmissionErrorCode.NOT_FOUND,
    );
  });
});
