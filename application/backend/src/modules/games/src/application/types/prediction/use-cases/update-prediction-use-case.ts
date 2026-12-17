import { Inject, Injectable } from '@nestjs/common';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { Prediction } from '../../../../domain/types/prediction/entities/prediction.js';
import type { PredictionManagementRepository } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import { PredictionManagementRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';

interface UpdatePredictionCommand {
  readonly predictionId: GameTypeId;
  readonly title: string;
  readonly description: string | null;
}

@Injectable()
export class UpdatePredictionUseCase {
  constructor(
    @Inject(PredictionManagementRepositoryProvider)
    private readonly predictionRepository: PredictionManagementRepository,
  ) {}

  async execute(command: UpdatePredictionCommand, userId: UserId): Promise<Prediction> {
    return this.predictionRepository.update(userId, command.predictionId, {
      title: command.title,
      description: command.description,
    });
  }
}
