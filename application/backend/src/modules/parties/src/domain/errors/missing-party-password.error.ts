import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class MissingPartyPasswordError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.PARTY_PASSWORD_REQUIRED, context);
  }
}
