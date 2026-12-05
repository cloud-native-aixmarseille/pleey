import { Inject, Injectable } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { Capability } from '@pleey/domain/capabilities';
import { type UserId } from '@pleey/domain/identity';
import { type ProjectId } from '@pleey/domain/project';
import type { Prediction } from '../../../../domain/types/prediction/entities/prediction.js';
import {
  type PredictionManagementRepository,
  PredictionManagementRepositoryProvider,
} from '../../../../domain/types/prediction/ports/prediction-management.repository.js';

import type { PlayableContentImportSource } from '../../shared/services/playable-content-import/import-source.js';
import { PredictionImportPromptMapper } from '../services/prediction-import-prompt-mapper.js';

interface CreatePredictionFromImportCommand {
  readonly description: string | null;
  readonly projectId: ProjectId;
  readonly source: PlayableContentImportSource;
  readonly title: string;
}

@Injectable()
export class CreatePredictionFromImportUseCase {
  constructor(
    @Inject(PredictionManagementRepositoryProvider)
    private readonly predictionRepository: PredictionManagementRepository,
    private readonly accessGuard: ProjectAccessService,
    private readonly importPromptMapper: PredictionImportPromptMapper,
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
  ) {}

  async execute(command: CreatePredictionFromImportCommand, userId: UserId): Promise<Prediction> {
    this.capabilities.require(Capability.IMPORTS);
    await this.accessGuard.assertCanManageProject(command.projectId, userId);

    const prompts = await this.importPromptMapper.map(command.source);

    return this.predictionRepository.createWithPrompts({
      description: command.description,
      projectId: command.projectId,
      prompts,
      title: command.title,
    });
  }
}
