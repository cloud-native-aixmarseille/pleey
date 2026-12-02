import { IdentityErrorCode } from '../enums/identity-error-code.enum.js';
import { IdentityError } from './identity.error.js';

export class InvalidRefreshTokenError extends IdentityError {
  constructor(context?: Record<string, unknown>) {
    super(IdentityErrorCode.INVALID_REFRESH_TOKEN, context);
  }
}
