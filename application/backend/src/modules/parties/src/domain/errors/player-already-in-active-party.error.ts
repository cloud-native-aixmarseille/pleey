import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class PlayerAlreadyInActivePartyError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.PLAYER_ALREADY_IN_ACTIVE_PARTY, context);
  }
}
