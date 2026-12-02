import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { Quiz } from '../../../../domain/types/quiz/entities/quiz.js';
import { QuizNotFoundError } from '../../../../domain/types/quiz/errors/index.js';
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
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(command: UpdateQuizCommand, userId: UserId): Promise<Quiz> {
    const quiz = await this.quizRepository.findById(command.quizId);
    if (!quiz) {
      throw new QuizNotFoundError({ quizId: command.quizId });
    }

    await this.accessGuard.assertCanManageProject(quiz.projectId, userId);

    return this.quizRepository.update(quiz.id, {
      title: command.title,
      description: command.description,
    });
  }
}
