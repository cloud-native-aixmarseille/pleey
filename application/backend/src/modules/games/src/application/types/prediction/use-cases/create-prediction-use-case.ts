import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { type UserId } from '@pleey/domain/identity';
import { type ProjectId } from '@pleey/domain/project';
import type { Prediction } from '../../../../domain/types/prediction/entities/prediction.js';
import type { PredictionManagementRepository } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import { PredictionManagementRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';

interface CreatePredictionCommand {
  readonly projectId: ProjectId;
  readonly title: string;
  readonly description: string | null;
}

@Injectable()
export class CreatePredictionUseCase {
  constructor(
    @Inject(PredictionManagementRepositoryProvider)
    private readonly predictionRepository: PredictionManagementRepository,
    private readonly accessGuard: ProjectAccessService,
  ) {}

  async execute(command: CreatePredictionCommand, userId: UserId): Promise<Prediction> {
    await this.accessGuard.assertCanManageProject(command.projectId, userId);

    return this.predictionRepository.create(command);
  }
}
