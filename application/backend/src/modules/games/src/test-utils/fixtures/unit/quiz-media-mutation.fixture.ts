import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { MediaMutationService } from '@pleey/backend-media/application';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { type ProjectAccessService } from '@pleey/backend-workspaces/application';
import { Capability } from '@pleey/domain/capabilities';
import { QuizQuestionKind as QuizQuestionType } from '@pleey/domain/game';
import { vi } from 'vitest';
import { QuizQuestionIdentifier } from '../../../application/types/quiz/services/quiz-question-identifier.js';
import { QuizQuestionMediaPreparationService } from '../../../application/types/quiz/services/quiz-question-media-preparation-service.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import { Quiz } from '../../../domain/types/quiz/entities/quiz.js';
import { QuizQuestion } from '../../../domain/types/quiz/entities/quiz-question.js';
import { type QuizManagementRepository } from '../../../domain/types/quiz/ports/quiz-management.repository.js';
import { type QuizQuestionRepository } from '../../../domain/types/quiz/ports/quiz-question.repository.js';
import { QuizQuestionMediaPolicy } from '../../../domain/types/quiz/services/quiz-question-media-policy.js';

export function createQuizMediaMutationFixture() {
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
  const readMedia = vi.fn().mockResolvedValue(Buffer.from('input'));
  const upload = { fileName: 'question.png', mimeType: 'image/png', readContent: readMedia };
  const openMedia = vi.fn().mockResolvedValue(upload);
  const publisher = {
    publish: vi
      .fn()
      .mockResolvedValue({ id: 'asset', mimeType: 'image/webp', uri: 'https://cdn.example.test/asset.webp' }),
    discard: vi.fn().mockResolvedValue(undefined),
  };
  return {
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
      media: { open: openMedia },
    },
    userId: backendTestIdentifiers.user(1),
    quizRepository: { findById: findQuiz } as unknown as QuizManagementRepository,
    questionRepository: {
      findById: vi.fn().mockResolvedValue(question),
      create: save,
      update: save,
    } as unknown as QuizQuestionRepository,
    guard: { assertCanManageProject } as unknown as ProjectAccessService,
    mutation: new MediaMutationService(
      publisher,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    ),
    preparation: new QuizQuestionMediaPreparationService(new QuizQuestionMediaPolicy()),
    publisher,
    save,
    findQuiz,
    assertCanManageProject,
    readMedia,
    openMedia,
    upload,
  };
}
