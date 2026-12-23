import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class HostAlreadyHasActivePartyForGameError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.HOST_ALREADY_HAS_ACTIVE_PARTY_FOR_GAME, context);
  }
}
