import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import {
  PredictionHasActivePartyError,
  PredictionNotFoundError,
} from '../../../../domain/types/prediction/errors/index.js';
import type { PredictionManagementRepository } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import { PredictionManagementRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';

@Injectable()
export class DeletePredictionUseCase {
  constructor(
    @Inject(PredictionManagementRepositoryProvider)
    private readonly predictionRepository: PredictionManagementRepository,
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(predictionId: GameTypeId, userId: UserId): Promise<boolean> {
    const prediction = await this.predictionRepository.findById(predictionId);
    if (!prediction) {
      throw new PredictionNotFoundError({ predictionId });
    }

    await this.accessGuard.assertCanManageProject(prediction.projectId, userId);

    if (await this.predictionRepository.hasActiveParty(prediction.gameId)) {
      throw new PredictionHasActivePartyError({
        gameId: prediction.gameId,
        predictionId: prediction.id,
      });
    }

    await this.predictionRepository.delete(prediction.id);

    return true;
  }
}
