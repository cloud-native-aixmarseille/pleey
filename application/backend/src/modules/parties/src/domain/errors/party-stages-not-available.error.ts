import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class PartyStagesNotAvailableError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.PARTY_STAGES_NOT_AVAILABLE, context);
  }
}
