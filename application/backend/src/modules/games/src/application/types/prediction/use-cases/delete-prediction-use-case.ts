import { Inject, Injectable } from '@nestjs/common';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { PredictionManagementRepository } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import { PredictionManagementRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';

@Injectable()
export class DeletePredictionUseCase {
  constructor(
    @Inject(PredictionManagementRepositoryProvider)
    private readonly predictionRepository: PredictionManagementRepository,
  ) {}

  async execute(predictionId: GameTypeId, userId: UserId): Promise<boolean> {
    await this.predictionRepository.delete(userId, predictionId);
    return true;
  }
}
