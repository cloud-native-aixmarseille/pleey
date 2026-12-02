import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class PartyNotFoundError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.PARTY_NOT_FOUND, context);
  }
}
