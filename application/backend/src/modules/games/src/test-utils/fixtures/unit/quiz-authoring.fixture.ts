import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { type ProjectAccessService } from '@pleey/backend-workspaces/application';
import { PlayableContentValuePolicy, QuizQuestionKind as QuizQuestionType } from '@pleey/domain/game';
import { vi } from 'vitest';
import { QuizQuestionIdentifier } from '../../../application/types/quiz/services/quiz-question-identifier.js';
import { CreateQuizQuestionUseCase } from '../../../application/types/quiz/use-cases/create-quiz-question-use-case.js';
import { UpdateQuizQuestionUseCase } from '../../../application/types/quiz/use-cases/update-quiz-question-use-case.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import { Quiz } from '../../../domain/types/quiz/entities/quiz.js';
import { QuizQuestion } from '../../../domain/types/quiz/entities/quiz-question.js';
import { type QuizManagementRepository } from '../../../domain/types/quiz/ports/quiz-management.repository.js';
import { type QuizQuestionRepository } from '../../../domain/types/quiz/ports/quiz-question.repository.js';
import { SelectableOptionPolicy } from '../../../domain/types/shared/services/selectable-option-policy.js';

export function createQuizAuthoringFixture() {
  const quizId = new GameTypeIdentifier().parse(backendTestIdentifiers.game(5));
  const questionId = new QuizQuestionIdentifier().parse(backendTestIdentifiers.partyStage(10));
  const quiz = new Quiz(
    quizId,
    backendTestIdentifiers.game(6),
    backendTestIdentifiers.project(1),
    'Quiz',
    null,
    new Date(),
    1,
  );
  const question = new QuizQuestion(questionId, quizId, 0, 'Question', QuizQuestionType.Multiple, 20, 100, []);
  const findQuiz = vi.fn().mockResolvedValue(quiz);
  const save = vi.fn().mockResolvedValue(question);
  const assertCanManageProject = vi.fn().mockResolvedValue(undefined);
  const fixture = {
    command: {
      quizId,
      questionId,
      questionText: 'Question',
      type: QuizQuestionType.Multiple,
      timeLimit: 20,
      points: 100,
      answers: [
        { text: 'Yes', isCorrect: true, position: 0 },
        { text: 'No', isCorrect: false, position: 1 },
      ],
    },
    userId: backendTestIdentifiers.user(1),
    quizRepository: { findById: findQuiz } as unknown as QuizManagementRepository,
    questionRepository: {
      findById: vi.fn().mockResolvedValue(question),
      create: save,
      update: save,
    } as unknown as QuizQuestionRepository,
    guard: { assertCanManageProject } as unknown as ProjectAccessService,
    save,
    findQuiz,
    assertCanManageProject,
  };
  return {
    ...fixture,
    createUseCase: () =>
      new CreateQuizQuestionUseCase(
        fixture.quizRepository,
        fixture.questionRepository,
        fixture.guard,
        new SelectableOptionPolicy(),
        new PlayableContentValuePolicy(),
      ),
    updateUseCase: () =>
      new UpdateQuizQuestionUseCase(
        fixture.quizRepository,
        fixture.questionRepository,
        fixture.guard,
        new SelectableOptionPolicy(),
        new PlayableContentValuePolicy(),
      ),
  };
}
