import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { type UserId } from '@pleey/domain/identity';
import type { PredictionPromptId } from '../../../../domain/types/prediction/entities/prediction-prompt.js';
import {
  PredictionNotFoundError,
  PredictionPromptNotFoundError,
} from '../../../../domain/types/prediction/errors/index.js';
import type { PredictionManagementRepository } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import { PredictionManagementRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import type { PredictionPromptRepository } from '../../../../domain/types/prediction/ports/prediction-prompt.repository.js';
import { PredictionPromptRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-prompt.repository.js';

@Injectable()
export class DeletePredictionPromptUseCase {
  constructor(
    @Inject(PredictionManagementRepositoryProvider)
    private readonly predictionRepository: PredictionManagementRepository,
    @Inject(PredictionPromptRepositoryProvider)
    private readonly promptRepository: PredictionPromptRepository,
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(promptId: PredictionPromptId, userId: UserId): Promise<boolean> {
    const prompt = await this.promptRepository.findById(promptId);
    if (!prompt) {
      throw new PredictionPromptNotFoundError({ promptId });
    }

    const prediction = await this.predictionRepository.findById(prompt.predictionId);
    if (!prediction) {
      throw new PredictionNotFoundError({ predictionId: prompt.predictionId, promptId });
    }

    await this.accessGuard.assertCanManageProject(prediction.projectId, userId);
    await this.promptRepository.delete(userId, promptId);

    return true;
  }
}
