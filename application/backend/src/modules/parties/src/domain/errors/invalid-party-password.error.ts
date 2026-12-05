import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class InvalidPartyPasswordError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.PARTY_PASSWORD_INVALID, context);
  }
}
