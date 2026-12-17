import type { GameTypeId } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { type ProjectId } from '@pleey/domain/project';
import type { Quiz, QuizId } from '../entities/quiz.js';
import type { QuizQuestionCreationData } from './quiz-question.repository.js';

export const QuizManagementRepositoryProvider = Symbol('QuizManagementRepository');

export interface CreateQuizData {
  readonly projectId: ProjectId;
  readonly title: string;
  readonly description: string | null;
}

export interface CreateQuizWithQuestionsData extends CreateQuizData {
  readonly questions: readonly QuizQuestionCreationData[];
}

export interface UpdateQuizData {
  readonly title: string;
  readonly description: string | null;
}

export interface QuizManagementRepository {
  create(userId: UserId, data: CreateQuizData): Promise<Quiz>;
  createWithQuestions(userId: UserId, data: CreateQuizWithQuestionsData): Promise<Quiz>;
  findById(id: GameTypeId): Promise<Quiz | null>;
  update(userId: UserId, id: QuizId, data: UpdateQuizData): Promise<Quiz>;
  delete(userId: UserId, id: QuizId): Promise<void>;
}
