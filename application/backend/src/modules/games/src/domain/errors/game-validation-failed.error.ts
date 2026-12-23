import { GameErrorCode } from '../enums/game-error-code.enum.js';
import { GameError } from './game.error.js';

export class GameValidationFailedError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.VALIDATION_FAILED, context);
  }
}
