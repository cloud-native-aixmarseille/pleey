import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class PartyCommandNotAvailableError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE, context);
  }
}
