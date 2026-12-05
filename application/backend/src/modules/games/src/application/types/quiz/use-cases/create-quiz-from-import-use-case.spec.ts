import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { Capability } from '@pleey/domain/capabilities';
import { describe, expect, it, vi } from 'vitest';
import { Quiz } from '../../../../domain/types/quiz/entities/quiz.js';
import { QuizQuestionType } from '../../../../domain/types/quiz/entities/quiz-question.js';
import { QuizErrorCode } from '../../../../domain/types/quiz/enums/quiz-error-code.enum.js';
import { QuizImportInvalidFileError } from '../../../../domain/types/quiz/errors/index.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { createPlayableContentImportSourceMock } from '../../../../test-utils/mock-factories/playable-content-import-source.mock-factory.js';
import { GameTypeIdentifier } from '../../shared/services/game-type-identifier.js';
import type { QuizImportQuestionMapper } from '../services/quiz-import-question-mapper.js';
import { CreateQuizFromImportUseCase } from './create-quiz-from-import-use-case.js';

describe('CreateQuizFromImportUseCase', () => {
  it('creates a quiz and imported questions through one repository command', async () => {
    // Arrange
    const gameTypeIdentifier = new GameTypeIdentifier();
    const quizId = gameTypeIdentifier.parse(backendTestIdentifiers.game(9));
    const gameId = backendTestIdentifiers.game(21);

    const createdQuiz = new Quiz(
      quizId,
      gameId,
      backendTestIdentifiers.project(4),
      'Sprint quiz',
      null,
      new Date('2026-06-01T10:00:00.000Z'),
      1,
    );
    const quizRepository = {
      createWithQuestions: vi.fn().mockResolvedValue(createdQuiz),
    } as unknown as QuizManagementRepository;
    const accessGuard = {
      assertCanManageProject: vi.fn().mockResolvedValue(undefined),
    };
    const importQuestionMapper = {
      map: vi.fn().mockResolvedValue([
        {
          answers: [
            { id: null, isCorrect: true, position: 0, text: 'Blue' },
            { id: null, isCorrect: false, position: 1, text: 'Green' },
          ],
          points: 1000,
          questionText: 'What color is the sky?',
          timeLimit: 20,
          type: QuizQuestionType.Multiple,
        },
      ]),
    } as unknown as QuizImportQuestionMapper;
    const useCase = new CreateQuizFromImportUseCase(
      quizRepository,
      accessGuard as never,
      importQuestionMapper,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    );
    const source = createPlayableContentImportSourceMock('quiz-import.json');

    // Act
    const quiz = await useCase.execute(
      {
        projectId: backendTestIdentifiers.project(4),
        title: 'Sprint quiz',
        description: null,
        source,
      },
      backendTestIdentifiers.user(12),
    );

    // Assert
    expect(accessGuard.assertCanManageProject).toHaveBeenCalledWith(
      backendTestIdentifiers.project(4),
      backendTestIdentifiers.user(12),
    );
    expect(importQuestionMapper.map).toHaveBeenCalledWith(source);
    expect(quizRepository.createWithQuestions).toHaveBeenCalledWith({
      projectId: backendTestIdentifiers.project(4),
      title: 'Sprint quiz',
      description: null,
      questions: [
        expect.objectContaining({
          points: 1000,
          questionText: 'What color is the sky?',
          timeLimit: 20,
          type: QuizQuestionType.Multiple,
        }),
      ],
    });
    expect(quiz).toBe(createdQuiz);
  });

  it('does not create a quiz when import parsing fails', async () => {
    // Arrange
    const quizRepository = {
      createWithQuestions: vi.fn(),
    } as unknown as QuizManagementRepository;
    const accessGuard = {
      assertCanManageProject: vi.fn().mockResolvedValue(undefined),
    };
    const importQuestionMapper = {
      map: vi.fn().mockImplementation(async () => {
        throw new QuizImportInvalidFileError();
      }),
    } as unknown as QuizImportQuestionMapper;
    const useCase = new CreateQuizFromImportUseCase(
      quizRepository,
      accessGuard as never,
      importQuestionMapper,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    );

    // Act + Assert
    await expect(
      useCase.execute(
        {
          projectId: backendTestIdentifiers.project(4),
          title: 'Sprint quiz',
          description: null,
          source: createPlayableContentImportSourceMock('quiz-import.json'),
        },
        backendTestIdentifiers.user(12),
      ),
    ).rejects.toThrow(QuizErrorCode.QUIZ_IMPORT_INVALID_FILE);
    expect(quizRepository.createWithQuestions).not.toHaveBeenCalled();
  });
});
