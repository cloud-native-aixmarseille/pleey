import { Inject, Injectable } from '@nestjs/common';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';

@Injectable()
export class DeleteQuizUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
  ) {}

  async execute(quizId: GameTypeId, userId: UserId): Promise<boolean> {
    await this.quizRepository.delete(userId, quizId);
    return true;
  }
}
