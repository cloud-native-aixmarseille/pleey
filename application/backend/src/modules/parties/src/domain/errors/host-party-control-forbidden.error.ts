import { GameError } from '@pleey/backend-games/contracts';
import { GameErrorCode } from '@pleey/domain/errors';

export class HostPartyControlForbiddenError extends GameError {
  constructor(context?: Record<string, unknown>) {
    super(GameErrorCode.HOST_PARTY_CONTROL_FORBIDDEN, context);
  }
}
