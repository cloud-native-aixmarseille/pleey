import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { GameTypeId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { Prediction } from '../../../../domain/types/prediction/entities/prediction.js';
import { PredictionNotFoundError } from '../../../../domain/types/prediction/errors/index.js';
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
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(command: UpdatePredictionCommand, userId: UserId): Promise<Prediction> {
    const prediction = await this.predictionRepository.findById(command.predictionId);
    if (!prediction) {
      throw new PredictionNotFoundError({ predictionId: command.predictionId });
    }

    await this.accessGuard.assertCanManageProject(prediction.projectId, userId);

    return this.predictionRepository.update(prediction.id, {
      title: command.title,
      description: command.description,
    });
  }
}
