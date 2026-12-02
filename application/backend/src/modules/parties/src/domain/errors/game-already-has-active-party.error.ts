import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class GameAlreadyHasActivePartyError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.GAME_ALREADY_HAS_ACTIVE_PARTY, context);
  }
}
