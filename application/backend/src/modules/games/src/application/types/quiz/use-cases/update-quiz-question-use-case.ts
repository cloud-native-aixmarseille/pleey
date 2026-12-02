import { Inject, Injectable } from '@nestjs/common';
import { MediaMutationService } from '@pleey/backend-media/api';
import { type MediaUploadSource } from '@pleey/backend-media/contracts';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { SelectableOptionInput } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import {
  type QuizQuestion,
  type QuizQuestionId,
  QuizQuestionType,
} from '../../../../domain/types/quiz/entities/quiz-question.js';
import { QuizErrorCode } from '../../../../domain/types/quiz/enums/quiz-error-code.enum.js';
import { QuestionNotFoundError, QuizNotFoundError } from '../../../../domain/types/quiz/errors/index.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import type { QuizQuestionRepository } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';
import { QuizQuestionRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';
import { SelectableOptionPolicy } from '../../../../domain/types/shared/services/selectable-option-policy.js';
import { QuizQuestionMediaPreparationService } from '../services/quiz-question-media-preparation-service.js';

interface UpdateQuizQuestionCommand {
  readonly questionId: QuizQuestionId;
  readonly position?: number;
  readonly questionText: string;
  readonly type: QuizQuestionType;
  readonly timeLimit: number;
  readonly points: number;
  readonly answers: readonly SelectableOptionInput[];
  readonly media?: MediaUploadSource | null;
}

@Injectable()
export class UpdateQuizQuestionUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
    @Inject(QuizQuestionRepositoryProvider)
    private readonly questionRepository: QuizQuestionRepository,
    private readonly accessGuard: ProjectAccessService,
    private readonly optionPolicy: SelectableOptionPolicy,
    private readonly mediaMutation: MediaMutationService,
    private readonly mediaPreparation: QuizQuestionMediaPreparationService,
  ) {}

  async execute(command: UpdateQuizQuestionCommand, userId: UserId): Promise<QuizQuestion> {
    const question = await this.questionRepository.findById(command.questionId);
    if (!question) {
      throw new QuestionNotFoundError({ questionId: command.questionId });
    }

    const quiz = await this.quizRepository.findById(question.quizId);
    if (!quiz) {
      throw new QuizNotFoundError({
        questionId: command.questionId,
        quizId: question.quizId,
      });
    }

    await this.accessGuard.assertCanManageProject(quiz.projectId, userId);
    const answers = this.optionPolicy.normalize(command.answers);
    this.assertAnswers(command.type, answers);

    const preparedMedia = await this.mediaPreparation.prepare(command.media);
    return this.mediaMutation.persist(preparedMedia, (media) =>
      this.questionRepository.update(command.questionId, {
        position: command.position,
        questionText: command.questionText,
        type: command.type,
        timeLimit: command.timeLimit,
        points: command.points,
        answers,
        media,
      }),
    );
  }

  private assertAnswers(type: QuizQuestionType, answers: ReturnType<SelectableOptionPolicy['normalize']>): void {
    const errorCodes = {
      invalidCorrectOption: QuizErrorCode.INVALID_CORRECT_ANSWER,
      emptyOptionText: QuizErrorCode.CORRECT_ANSWER_OPTION_EMPTY,
    };

    if (type === QuizQuestionType.TrueFalse) {
      this.optionPolicy.assertTrueFalseOptions(answers, errorCodes);
      return;
    }

    this.optionPolicy.assertMultipleChoiceOptions(answers, errorCodes);
  }
}
