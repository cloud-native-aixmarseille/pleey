import type { SelectableOption } from '@pleey/domain/game';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { PredictionId } from '../entities/prediction.js';
import { PredictionPrompt, type PredictionPromptId } from '../entities/prediction-prompt.js';

export const PredictionPromptRepositoryProvider = Symbol('PredictionPromptRepository');

export interface PredictionPromptCreationData {
  readonly promptText: string;
  readonly timeLimit: number | null;
  readonly points: number;
  readonly options: readonly SelectableOption[];
}

export interface PredictionPromptMutationData extends PredictionPromptCreationData {
  readonly position?: number;
}

export interface PredictionPromptRepository {
  create(predictionId: PredictionId, data: PredictionPromptMutationData): Promise<PredictionPrompt>;
  findById(id: PredictionPromptId): Promise<PredictionPrompt | null>;
  findByPredictionId(predictionId: PredictionId, query: PaginationQuery): Promise<PaginatedResult<PredictionPrompt>>;
  update(id: PredictionPromptId, data: PredictionPromptMutationData): Promise<PredictionPrompt>;
  delete(id: PredictionPromptId): Promise<void>;
}
