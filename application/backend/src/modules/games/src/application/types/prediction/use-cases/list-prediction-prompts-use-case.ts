import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { PredictionPrompt } from '../../../../domain/types/prediction/entities/prediction-prompt.js';
import { PredictionNotFoundError } from '../../../../domain/types/prediction/errors/index.js';
import type { PredictionManagementRepository } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import { PredictionManagementRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import type { PredictionPromptRepository } from '../../../../domain/types/prediction/ports/prediction-prompt.repository.js';
import { PredictionPromptRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-prompt.repository.js';

@Injectable()
export class ListPredictionPromptsUseCase {
  constructor(
    @Inject(PredictionManagementRepositoryProvider)
    private readonly predictionRepository: PredictionManagementRepository,
    @Inject(PredictionPromptRepositoryProvider)
    private readonly promptRepository: PredictionPromptRepository,
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(
    predictionId: GameTypeId,
    userId: UserId,
    query: PaginationQuery,
  ): Promise<PaginatedResult<PredictionPrompt>> {
    const prediction = await this.predictionRepository.findById(predictionId);
    if (!prediction) {
      throw new PredictionNotFoundError({ predictionId });
    }

    await this.accessGuard.assertCanManageProject(prediction.projectId, userId);

    return this.promptRepository.findByPredictionId(prediction.id, query);
  }
}
