import { GameErrorCode } from '../enums/game-error-code.enum.js';
import { GameError } from './game.error.js';

export class GameNotFoundError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.GAME_NOT_FOUND, context);
  }
}
