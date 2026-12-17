import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { GameTypeId, SelectableOptionInput } from '@pleey/domain/game';
import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import { GameValidationFailedError } from '../../../../domain/errors/game-validation-failed.error.js';
import { type QuizQuestion, QuizQuestionType } from '../../../../domain/types/quiz/entities/quiz-question.js';
import { QuizErrorCode } from '../../../../domain/types/quiz/enums/quiz-error-code.enum.js';
import { QuizNotFoundError } from '../../../../domain/types/quiz/errors/index.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import type { QuizQuestionRepository } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';
import { QuizQuestionRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';
import { SelectableOptionPolicy } from '../../../../domain/types/shared/services/selectable-option-policy.js';

interface CreateQuizQuestionCommand {
  readonly quizId: GameTypeId;
  readonly position?: number;
  readonly questionText: string;
  readonly type: QuizQuestionType;
  readonly timeLimit: number | null;
  readonly points: number;
  readonly answers: readonly SelectableOptionInput[];
}

@Injectable()
export class CreateQuizQuestionUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
    @Inject(QuizQuestionRepositoryProvider)
    private readonly questionRepository: QuizQuestionRepository,
    private readonly accessGuard: ProjectAccessService,
    private readonly optionPolicy: SelectableOptionPolicy,
    private readonly valuePolicy: PlayableContentValuePolicy,
  ) {}

  async execute(command: CreateQuizQuestionCommand, userId: UserId): Promise<QuizQuestion> {
    const quiz = await this.quizRepository.findById(command.quizId);
    if (!quiz) {
      throw new QuizNotFoundError({ quizId: command.quizId });
    }

    await this.accessGuard.assertCanManageProject(quiz.projectId, userId);
    if (!this.valuePolicy.isValidTimeLimit(command.timeLimit) || !this.valuePolicy.isValidPoints(command.points)) {
      throw new GameValidationFailedError({ reason: 'invalidAuthoredValues' });
    }
    const answers = this.optionPolicy.normalize(command.answers);
    this.assertAnswers(command.type, answers);

    return this.questionRepository.create(userId, quiz.id, {
      position: command.position,
      questionText: command.questionText,
      type: command.type,
      timeLimit: command.timeLimit,
      points: command.points,
      answers,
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
