import { describe, expect, it } from 'vitest';
import { ImportSubmissionErrorCode } from '../../../domain/imports/enums/import-submission-error-code.enum.js';
import { QuizErrorCode } from '../../../domain/types/quiz/enums/quiz-error-code.enum.js';
import { QuizImportInvalidFileError } from '../../../domain/types/quiz/errors/index.js';
import { ImportProcessingFixture } from '../../../test-utils/fixtures/unit/import-processing.fixture.js';

describe('ProcessImportUseCase', () => {
  it('retains a safe item location and publishes nothing on invalid input', async () => {
    // Arrange
    const fixture = new ImportProcessingFixture();
    fixture.quizzes.map.mockRejectedValue(
      new QuizImportInvalidFileError({ itemIndex: 2, fileName: 'private.txt', content: 'private content' }),
    );
    // Act
    await fixture.process().execute(fixture.submission.id);
    // Assert
    expect(fixture.store.fail).toHaveBeenCalledWith(fixture.submission.id, QuizErrorCode.QUIZ_IMPORT_INVALID_FILE, {
      itemIndex: 2,
    });
    expect(fixture.store.publish).not.toHaveBeenCalled();
  });
  it('leaves technical failure retryable under pg-boss', async () => {
    // Arrange
    const fixture = new ImportProcessingFixture();
    fixture.inputs.open.mockRejectedValue(new Error('STORAGE_UNAVAILABLE'));
    // Act + Assert
    await expect(fixture.process().execute(fixture.submission.id)).rejects.toThrow('STORAGE_UNAVAILABLE');
    expect(fixture.store.fail).not.toHaveBeenCalled();
    expect(fixture.store.publish).not.toHaveBeenCalled();
  });
  it('reconciles an already terminal delivery without reading retained input', async () => {
    // Arrange
    const fixture = new ImportProcessingFixture();
    fixture.store.begin.mockResolvedValue(null);
    // Act
    await fixture.process().execute(fixture.submission.id);
    // Assert
    expect(fixture.inputs.open).not.toHaveBeenCalled();
  });
  it.each([0, 2])('rejects %s parsed items outside the configured limit before publication', async (count) => {
    // Arrange
    const fixture = new ImportProcessingFixture();
    fixture.quizzes.map.mockResolvedValue(Array.from({ length: count }, () => fixture.question));
    // Act
    await fixture.process(1).execute(fixture.submission.id);
    // Assert
    expect(fixture.store.fail).toHaveBeenCalledWith(
      fixture.submission.id,
      ImportSubmissionErrorCode.INVALID_INPUT,
      undefined,
    );
    expect(fixture.store.publish).not.toHaveBeenCalled();
  });
  it('does not publish after shutdown while parsing', async () => {
    // Arrange
    const fixture = new ImportProcessingFixture();
    const stop = new AbortController();
    fixture.quizzes.map.mockImplementation(async () => {
      stop.abort(new Error('STOPPING'));
      return [fixture.question];
    });
    // Act + Assert
    await expect(fixture.process().execute(fixture.submission.id, stop.signal)).rejects.toThrow('STOPPING');
    expect(fixture.store.fail).not.toHaveBeenCalled();
    expect(fixture.store.publish).not.toHaveBeenCalled();
  });
});
