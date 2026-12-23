import { Inject, Injectable } from '@nestjs/common';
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
  ) {}

  async execute(command: CreateQuizCommand, userId: UserId): Promise<Quiz> {
    return this.quizRepository.create(userId, command);
  }
}
