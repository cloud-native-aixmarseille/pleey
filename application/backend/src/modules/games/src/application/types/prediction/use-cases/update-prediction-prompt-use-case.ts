import { Inject, Injectable } from '@nestjs/common';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import type { SelectableOptionInput } from '@pleey/domain/game';
import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import { GameValidationFailedError } from '../../../../domain/errors/game-validation-failed.error.js';
import type {
  PredictionPrompt,
  PredictionPromptId,
} from '../../../../domain/types/prediction/entities/prediction-prompt.js';
import { PredictionErrorCode } from '../../../../domain/types/prediction/enums/prediction-error-code.enum.js';
import {
  PredictionNotFoundError,
  PredictionPromptNotFoundError,
} from '../../../../domain/types/prediction/errors/index.js';
import type { PredictionManagementRepository } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import { PredictionManagementRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import type { PredictionPromptRepository } from '../../../../domain/types/prediction/ports/prediction-prompt.repository.js';
import { PredictionPromptRepositoryProvider } from '../../../../domain/types/prediction/ports/prediction-prompt.repository.js';
import { SelectableOptionPolicy } from '../../../../domain/types/shared/services/selectable-option-policy.js';

interface UpdatePredictionPromptCommand {
  readonly promptId: PredictionPromptId;
  readonly position?: number;
  readonly promptText: string;
  readonly timeLimit: number | null;
  readonly points: number;
  readonly options: readonly SelectableOptionInput[];
}

@Injectable()
export class UpdatePredictionPromptUseCase {
  constructor(
    @Inject(PredictionManagementRepositoryProvider)
    private readonly predictionRepository: PredictionManagementRepository,
    @Inject(PredictionPromptRepositoryProvider)
    private readonly promptRepository: PredictionPromptRepository,
    private readonly accessGuard: ProjectAccessService,
    private readonly optionPolicy: SelectableOptionPolicy,
    private readonly valuePolicy: PlayableContentValuePolicy,
  ) {}

  async execute(command: UpdatePredictionPromptCommand, userId: UserId): Promise<PredictionPrompt> {
    const prompt = await this.promptRepository.findById(command.promptId);
    if (!prompt) {
      throw new PredictionPromptNotFoundError({ promptId: command.promptId });
    }

    const prediction = await this.predictionRepository.findById(prompt.predictionId);
    if (!prediction) {
      throw new PredictionNotFoundError({
        predictionId: prompt.predictionId,
        promptId: command.promptId,
      });
    }

    await this.accessGuard.assertCanManageProject(prediction.projectId, userId);
    if (!this.valuePolicy.isValidTimeLimit(command.timeLimit) || !this.valuePolicy.isValidPoints(command.points)) {
      throw new GameValidationFailedError({ reason: 'invalidAuthoredValues' });
    }
    const options = this.optionPolicy.normalize(command.options);
    this.optionPolicy.assertMultipleChoiceOptions(options, {
      invalidCorrectOption: PredictionErrorCode.INVALID_CORRECT_OPTION,
      emptyOptionText: PredictionErrorCode.OPTION_TEXT_EMPTY,
    });

    return this.promptRepository.update(userId, command.promptId, {
      position: command.position,
      promptText: command.promptText,
      timeLimit: command.timeLimit,
      points: command.points,
      options,
    });
  }
}
