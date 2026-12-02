import { DomainError } from '@pleey/backend-primitives/errors';
import { GAME_ERROR_DEFINITIONS, GameErrorCode } from '../enums/game-error-code.enum.js';

export abstract class GameError extends DomainError<GameErrorCode> {
  protected constructor(code: GameErrorCode, context?: Record<string, unknown>) {
    super(GAME_ERROR_DEFINITIONS[code], context);
  }
}
