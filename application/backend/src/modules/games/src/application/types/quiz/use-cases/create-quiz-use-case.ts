import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { type UserId } from '@pleey/domain/identity';
import { type ProjectId } from '@pleey/domain/project';
import type { Quiz } from '../../../../domain/types/quiz/entities/quiz.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';

interface CreateQuizCommand {
  readonly projectId: ProjectId;
  readonly title: string;
  readonly description: string | null;
}

@Injectable()
export class CreateQuizUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(command: CreateQuizCommand, userId: UserId): Promise<Quiz> {
    await this.accessGuard.assertCanManageProject(command.projectId, userId);

    return this.quizRepository.create(command);
  }
}
