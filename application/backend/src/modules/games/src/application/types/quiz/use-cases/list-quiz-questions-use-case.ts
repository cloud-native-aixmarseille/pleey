import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { QuizQuestion } from '../../../../domain/types/quiz/entities/quiz-question.js';
import { QuizNotFoundError } from '../../../../domain/types/quiz/errors/index.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import type { QuizQuestionRepository } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';
import { QuizQuestionRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';

@Injectable()
export class ListQuizQuestionsUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
    @Inject(QuizQuestionRepositoryProvider)
    private readonly questionRepository: QuizQuestionRepository,
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(quizId: GameTypeId, userId: UserId, query: PaginationQuery): Promise<PaginatedResult<QuizQuestion>> {
    const quiz = await this.quizRepository.findById(quizId);
    if (!quiz) {
      throw new QuizNotFoundError({ quizId });
    }

    await this.accessGuard.assertCanManageProject(quiz.projectId, userId);

    return this.questionRepository.findByQuizId(quiz.id, query);
  }
}
