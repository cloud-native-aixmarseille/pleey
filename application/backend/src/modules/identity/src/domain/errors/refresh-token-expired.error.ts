import { IdentityErrorCode } from '../enums/identity-error-code.enum.js';
import { IdentityError } from './identity.error.js';

export class RefreshTokenExpiredError extends IdentityError {
  constructor(context?: Record<string, unknown>) {
    super(IdentityErrorCode.REFRESH_TOKEN_EXPIRED, context);
  }
}
