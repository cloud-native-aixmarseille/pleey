import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import { QuizHasActivePartyError, QuizNotFoundError } from '../../../../domain/types/quiz/errors/index.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';

@Injectable()
export class DeleteQuizUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(quizId: GameTypeId, userId: UserId): Promise<boolean> {
    const quiz = await this.quizRepository.findById(quizId);
    if (!quiz) {
      throw new QuizNotFoundError({ quizId });
    }

    await this.accessGuard.assertCanManageProject(quiz.projectId, userId);

    if (await this.quizRepository.hasActiveParty(quiz.gameId)) {
      throw new QuizHasActivePartyError({
        gameId: quiz.gameId,
        quizId: quiz.id,
      });
    }

    await this.quizRepository.delete(quiz.id);

    return true;
  }
}
