import { GameErrorCode } from '@pleey/domain/errors';
import { GameType } from '@pleey/domain/game';
import { describe, expect, it } from 'vitest';
import type { GameTypePartyStageConfigurationProvider } from './game-type-party-stage-configuration-provider-registry.js';
import { GameTypePartyStageConfigurationProviderRegistry } from './game-type-party-stage-configuration-provider-registry.js';

describe('GameTypePartyStageConfigurationProviderRegistry', () => {
  it('resolves stage configuration providers using game-type value objects', () => {
    // Arrange
    const quizProvider = {} as GameTypePartyStageConfigurationProvider;
    const predictionProvider = {} as GameTypePartyStageConfigurationProvider;
    // Act
    const registry = new GameTypePartyStageConfigurationProviderRegistry([
      {
        gameType: GameType.Prediction,
        provider: predictionProvider,
      },
      {
        gameType: GameType.Quiz,
        provider: quizProvider,
      },
    ]);

    // Assert
    expect(registry.resolveByGameType(GameType.Prediction)).toBe(predictionProvider);
    expect(registry.resolveByGameType(GameType.Quiz)).toBe(quizProvider);
  });

  it('rejects duplicate game-type bindings', () => {
    // Arrange + Act + Assert
    expect(
      () =>
        new GameTypePartyStageConfigurationProviderRegistry([
          {
            gameType: GameType.Quiz,
            provider: {} as GameTypePartyStageConfigurationProvider,
          },
          {
            gameType: GameType.Quiz,
            provider: {} as GameTypePartyStageConfigurationProvider,
          },
        ]),
    ).toThrow(GameErrorCode.VALIDATION_FAILED);
  });
});
