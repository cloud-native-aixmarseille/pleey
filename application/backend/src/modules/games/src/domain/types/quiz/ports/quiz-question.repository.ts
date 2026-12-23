import type { SelectableOption } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { QuizId } from '../entities/quiz.js';
import { QuizQuestion, type QuizQuestionId, type QuizQuestionType } from '../entities/quiz-question.js';

export const QuizQuestionRepositoryProvider = Symbol('QuizQuestionRepository');

export interface QuizQuestionCreationData {
  readonly questionText: string;
  readonly type: QuizQuestionType;
  readonly timeLimit: number | null;
  readonly points: number;
  readonly answers: readonly SelectableOption[];
  readonly clearMedia?: boolean;
}

export interface QuizQuestionMutationData extends QuizQuestionCreationData {
  readonly position?: number;
}

export interface QuizQuestionRepository {
  create(userId: UserId, quizId: QuizId, data: QuizQuestionMutationData): Promise<QuizQuestion>;
  findByMediaAssetId(assetId: string): Promise<QuizQuestion | null>;
  findById(id: QuizQuestionId): Promise<QuizQuestion | null>;
  findByQuizId(quizId: QuizId, query: PaginationQuery): Promise<PaginatedResult<QuizQuestion>>;
  update(userId: UserId, id: QuizQuestionId, data: QuizQuestionMutationData): Promise<QuizQuestion>;
  delete(userId: UserId, id: QuizQuestionId): Promise<void>;
}
