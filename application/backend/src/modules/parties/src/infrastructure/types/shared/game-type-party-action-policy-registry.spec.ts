import { GameErrorCode } from '@pleey/domain/errors';
import { GameType } from '@pleey/domain/game';
import { describe, expect, it } from 'vitest';
import type { GameTypePartyActionPolicy } from '../../../application/types/shared/ports/game-type-party-action-policy-registry.port.js';
import { GameTypePartyActionPolicyRegistry } from './game-type-party-action-policy-registry.js';

describe('GameTypePartyActionPolicyRegistry', () => {
  it('resolves policies using game-type value objects', () => {
    // Arrange
    const quizPolicy = {} as GameTypePartyActionPolicy;
    const predictionPolicy = {} as GameTypePartyActionPolicy;
    // Act
    const registry = new GameTypePartyActionPolicyRegistry([
      {
        gameType: GameType.Prediction,
        provider: predictionPolicy,
      },
      {
        gameType: GameType.Quiz,
        provider: quizPolicy,
      },
    ]);

    // Assert
    expect(registry.resolveByGameType(GameType.Prediction)).toBe(predictionPolicy);
    expect(registry.resolveByGameType(GameType.Quiz)).toBe(quizPolicy);
  });

  it('rejects duplicate game-type bindings', () => {
    // Arrange + Act + Assert
    expect(
      () =>
        new GameTypePartyActionPolicyRegistry([
          {
            gameType: GameType.Quiz,
            provider: {} as GameTypePartyActionPolicy,
          },
          {
            gameType: GameType.Quiz,
            provider: {} as GameTypePartyActionPolicy,
          },
        ]),
    ).toThrow(GameErrorCode.VALIDATION_FAILED);
  });
});
