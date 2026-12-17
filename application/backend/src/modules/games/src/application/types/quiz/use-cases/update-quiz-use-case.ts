import { Inject, Injectable } from '@nestjs/common';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { Quiz } from '../../../../domain/types/quiz/entities/quiz.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';

interface UpdateQuizCommand {
  readonly quizId: GameTypeId;
  readonly title: string;
  readonly description: string | null;
}

@Injectable()
export class UpdateQuizUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
  ) {}

  async execute(command: UpdateQuizCommand, userId: UserId): Promise<Quiz> {
    return this.quizRepository.update(userId, command.quizId, {
      title: command.title,
      description: command.description,
    });
  }
}
