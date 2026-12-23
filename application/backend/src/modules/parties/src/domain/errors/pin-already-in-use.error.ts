import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class PinAlreadyInUseError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.PIN_ALREADY_IN_USE, context);
  }
}
