import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { type UserId } from '@pleey/domain/identity';
import { type ProjectId } from '@pleey/domain/project';
import type { Quiz } from '../../../../domain/types/quiz/entities/quiz.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import type { PlayableContentImportSource } from '../../shared/services/playable-content-import/import-source.js';
import { QuizImportQuestionMapper } from '../services/quiz-import-question-mapper.js';

interface CreateQuizFromImportCommand {
  readonly description: string | null;
  readonly projectId: ProjectId;
  readonly source: PlayableContentImportSource;
  readonly title: string;
}

@Injectable()
export class CreateQuizFromImportUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
    private readonly accessGuard: ProjectAccessService,
    private readonly importQuestionMapper: QuizImportQuestionMapper,
  ) {}

  async execute(command: CreateQuizFromImportCommand, userId: UserId): Promise<Quiz> {
    await this.accessGuard.assertCanManageProject(command.projectId, userId);

    const questions = await this.importQuestionMapper.map(command.source);

    return this.quizRepository.createWithQuestions({
      description: command.description,
      projectId: command.projectId,
      questions,
      title: command.title,
    });
  }
}
