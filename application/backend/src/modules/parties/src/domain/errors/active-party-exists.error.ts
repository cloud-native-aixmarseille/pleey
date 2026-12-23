import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class ActivePartyExistsError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.ACTIVE_PARTY_EXISTS, context);
  }
}
