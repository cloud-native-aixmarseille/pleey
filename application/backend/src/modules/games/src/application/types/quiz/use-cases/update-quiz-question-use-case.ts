import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { SelectableOptionInput } from '@pleey/domain/game';
import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import { GameValidationFailedError } from '../../../../domain/errors/game-validation-failed.error.js';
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

interface UpdateQuizQuestionCommand {
  readonly questionId: QuizQuestionId;
  readonly position?: number;
  readonly questionText: string;
  readonly type: QuizQuestionType;
  readonly timeLimit: number | null;
  readonly points: number;
  readonly answers: readonly SelectableOptionInput[];
  readonly clearMedia?: boolean;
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
    private readonly valuePolicy: PlayableContentValuePolicy,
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
    if (!this.valuePolicy.isValidTimeLimit(command.timeLimit) || !this.valuePolicy.isValidPoints(command.points)) {
      throw new GameValidationFailedError({ reason: 'invalidAuthoredValues' });
    }
    const answers = this.optionPolicy.normalize(command.answers);
    this.assertAnswers(command.type, answers);

    return this.questionRepository.update(userId, command.questionId, {
      position: command.position,
      questionText: command.questionText,
      type: command.type,
      timeLimit: command.timeLimit,
      points: command.points,
      answers,
      clearMedia: command.clearMedia,
    });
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
