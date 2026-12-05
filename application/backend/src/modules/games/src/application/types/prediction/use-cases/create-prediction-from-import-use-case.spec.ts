import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { Capability } from '@pleey/domain/capabilities';
import { describe, expect, it, vi } from 'vitest';
import { Prediction } from '../../../../domain/types/prediction/entities/prediction.js';
import { PredictionErrorCode } from '../../../../domain/types/prediction/enums/prediction-error-code.enum.js';
import { PredictionImportUnsupportedFormatError } from '../../../../domain/types/prediction/errors/index.js';
import type { PredictionManagementRepository } from '../../../../domain/types/prediction/ports/prediction-management.repository.js';
import { createPlayableContentImportSourceMock } from '../../../../test-utils/mock-factories/playable-content-import-source.mock-factory.js';
import { GameTypeIdentifier } from '../../shared/services/game-type-identifier.js';
import type { PredictionImportPromptMapper } from '../services/prediction-import-prompt-mapper.js';
import { CreatePredictionFromImportUseCase } from './create-prediction-from-import-use-case.js';

describe('CreatePredictionFromImportUseCase', () => {
  it('creates a prediction and imported prompts through one repository command', async () => {
    // Arrange
    const gameTypeIdentifier = new GameTypeIdentifier();
    const predictionId = gameTypeIdentifier.parse(backendTestIdentifiers.game(13));
    const gameId = backendTestIdentifiers.game(31);

    const createdPrediction = new Prediction(
      predictionId,
      gameId,
      backendTestIdentifiers.project(7),
      'Sprint prediction',
      null,
      new Date('2026-06-01T10:00:00.000Z'),
      1,
    );
    const predictionRepository = {
      createWithPrompts: vi.fn().mockResolvedValue(createdPrediction),
    } as unknown as PredictionManagementRepository;
    const accessGuard = {
      assertCanManageProject: vi.fn().mockResolvedValue(undefined),
    };
    const importPromptMapper = {
      map: vi.fn().mockResolvedValue([
        {
          options: [
            { id: null, isCorrect: true, position: 0, text: 'Home' },
            { id: null, isCorrect: false, position: 1, text: 'Away' },
          ],
          points: 250,
          promptText: 'Who wins?',
          timeLimit: 30,
        },
      ]),
    } as unknown as PredictionImportPromptMapper;
    const useCase = new CreatePredictionFromImportUseCase(
      predictionRepository,
      accessGuard as never,
      importPromptMapper,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    );
    const source = createPlayableContentImportSourceMock('prediction-import.json');

    // Act
    const prediction = await useCase.execute(
      {
        projectId: backendTestIdentifiers.project(7),
        title: 'Sprint prediction',
        description: null,
        source,
      },
      backendTestIdentifiers.user(17),
    );

    // Assert
    expect(accessGuard.assertCanManageProject).toHaveBeenCalledWith(
      backendTestIdentifiers.project(7),
      backendTestIdentifiers.user(17),
    );
    expect(importPromptMapper.map).toHaveBeenCalledWith(source);
    expect(predictionRepository.createWithPrompts).toHaveBeenCalledWith({
      projectId: backendTestIdentifiers.project(7),
      title: 'Sprint prediction',
      description: null,
      prompts: [
        expect.objectContaining({
          points: 250,
          promptText: 'Who wins?',
          timeLimit: 30,
        }),
      ],
    });
    expect(prediction).toBe(createdPrediction);
  });

  it('does not create a prediction when import parsing fails', async () => {
    // Arrange
    const predictionRepository = {
      createWithPrompts: vi.fn(),
    } as unknown as PredictionManagementRepository;
    const accessGuard = {
      assertCanManageProject: vi.fn().mockResolvedValue(undefined),
    };
    const importPromptMapper = {
      map: vi.fn().mockImplementation(async () => {
        throw new PredictionImportUnsupportedFormatError();
      }),
    } as unknown as PredictionImportPromptMapper;
    const useCase = new CreatePredictionFromImportUseCase(
      predictionRepository,
      accessGuard as never,
      importPromptMapper,
      createStartupCapabilitiesFixture({ [Capability.MEDIA]: true, [Capability.IMPORTS]: true }),
    );

    // Act + Assert
    await expect(
      useCase.execute(
        {
          projectId: backendTestIdentifiers.project(7),
          title: 'Sprint prediction',
          description: null,
          source: createPlayableContentImportSourceMock('prediction-import.docx'),
        },
        backendTestIdentifiers.user(17),
      ),
    ).rejects.toThrow(PredictionErrorCode.PREDICTION_IMPORT_UNSUPPORTED_FORMAT);
    expect(predictionRepository.createWithPrompts).not.toHaveBeenCalled();
  });
});
