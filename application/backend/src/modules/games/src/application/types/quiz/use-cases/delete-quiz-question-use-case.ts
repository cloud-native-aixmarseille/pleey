import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { type UserId } from '@pleey/domain/identity';
import type { QuizQuestionId } from '../../../../domain/types/quiz/entities/quiz-question.js';
import { QuestionNotFoundError, QuizNotFoundError } from '../../../../domain/types/quiz/errors/index.js';
import type { QuizManagementRepository } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import { QuizManagementRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import type { QuizQuestionRepository } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';
import { QuizQuestionRepositoryProvider } from '../../../../domain/types/quiz/ports/quiz-question.repository.js';

@Injectable()
export class DeleteQuizQuestionUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider)
    private readonly quizRepository: QuizManagementRepository,
    @Inject(QuizQuestionRepositoryProvider)
    private readonly questionRepository: QuizQuestionRepository,
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(questionId: QuizQuestionId, userId: UserId): Promise<boolean> {
    const question = await this.questionRepository.findById(questionId);
    if (!question) {
      throw new QuestionNotFoundError({ questionId });
    }

    const quiz = await this.quizRepository.findById(question.quizId);
    if (!quiz) {
      throw new QuizNotFoundError({ questionId, quizId: question.quizId });
    }

    await this.accessGuard.assertCanManageProject(quiz.projectId, userId);
    await this.questionRepository.delete(userId, questionId);

    return true;
  }
}
