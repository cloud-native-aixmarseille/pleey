import type { GameTypeId } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { type ProjectId } from '@pleey/domain/project';
import type { Prediction, PredictionId } from '../entities/prediction.js';
import type { PredictionPromptCreationData } from './prediction-prompt.repository.js';

export const PredictionManagementRepositoryProvider = Symbol('PredictionManagementRepository');

export interface CreatePredictionData {
  readonly projectId: ProjectId;
  readonly title: string;
  readonly description: string | null;
}

export interface CreatePredictionWithPromptsData extends CreatePredictionData {
  readonly prompts: readonly PredictionPromptCreationData[];
}

export interface UpdatePredictionData {
  readonly title: string;
  readonly description: string | null;
}

export interface PredictionManagementRepository {
  create(userId: UserId, data: CreatePredictionData): Promise<Prediction>;
  createWithPrompts(userId: UserId, data: CreatePredictionWithPromptsData): Promise<Prediction>;
  findById(id: GameTypeId): Promise<Prediction | null>;
  update(userId: UserId, id: PredictionId, data: UpdatePredictionData): Promise<Prediction>;
  delete(userId: UserId, id: PredictionId): Promise<void>;
}
