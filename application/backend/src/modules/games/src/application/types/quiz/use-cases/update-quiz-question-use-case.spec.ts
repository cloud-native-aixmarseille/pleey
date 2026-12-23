import { GameErrorCode, QuizErrorCode } from '@pleey/domain/errors';
import { describe, expect, it } from 'vitest';
import { createQuizAuthoringFixture } from '../../../../test-utils/fixtures/unit/quiz-authoring.fixture.js';

describe('UpdateQuizQuestionUseCase', () => {
  it('rejects unauthorized authoring before persistence', async () => {
    // Arrange
    const fixture = createQuizAuthoringFixture();
    const denied = new Error('NOT_A_MEMBER');
    fixture.assertCanManageProject.mockRejectedValue(denied);
    // Act + Assert
    await expect(fixture.updateUseCase().execute(fixture.command, fixture.userId)).rejects.toBe(denied);
    expect(fixture.save).not.toHaveBeenCalled();
  });
  it('rejects invalid answers before persistence', async () => {
    // Arrange
    const fixture = createQuizAuthoringFixture();
    // Act + Assert
    await expect(fixture.updateUseCase().execute({ ...fixture.command, answers: [] }, fixture.userId)).rejects.toThrow(
      QuizErrorCode.INVALID_CORRECT_ANSWER,
    );
    expect(fixture.save).not.toHaveBeenCalled();
  });
  it.each([{ timeLimit: 4 }, { timeLimit: 5.5 }, { points: -1 }, { points: 2_147_483_648 }])(
    'rejects invalid authored values before side effects: %j',
    async (values) => {
      // Arrange
      const fixture = createQuizAuthoringFixture();
      // Act + Assert
      await expect(
        fixture.updateUseCase().execute({ ...fixture.command, ...values }, fixture.userId),
      ).rejects.toMatchObject({ code: GameErrorCode.VALIDATION_FAILED });
      expect(fixture.save).not.toHaveBeenCalled();
    },
  );
  it('preserves explicit untimed authoring and zero points', async () => {
    // Arrange
    const fixture = createQuizAuthoringFixture();
    // Act
    await fixture.updateUseCase().execute({ ...fixture.command, timeLimit: null, points: 0 }, fixture.userId);
    // Assert
    expect(fixture.save).toHaveBeenCalledWith(
      fixture.userId,
      expect.anything(),
      expect.objectContaining({ timeLimit: null, points: 0 }),
    );
  });
  it.each([true, false, undefined])('preserves explicit media removal intent: %s', async (clearMedia) => {
    // Arrange
    const fixture = createQuizAuthoringFixture();
    // Act
    await fixture.updateUseCase().execute({ ...fixture.command, clearMedia }, fixture.userId);
    // Assert
    expect(fixture.save).toHaveBeenCalledWith(
      fixture.userId,
      fixture.command.questionId,
      expect.objectContaining({ clearMedia }),
    );
  });
});
