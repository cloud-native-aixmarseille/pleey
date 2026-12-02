import { IdentityErrorCode } from '../enums/identity-error-code.enum.js';
import { IdentityError } from './identity.error.js';

export class InvalidCredentialsError extends IdentityError {
  constructor(context?: Record<string, unknown>) {
    super(IdentityErrorCode.INVALID_CREDENTIALS, context);
  }
}
