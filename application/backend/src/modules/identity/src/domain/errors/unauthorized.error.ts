import { IdentityErrorCode } from '../enums/identity-error-code.enum.js';
import { IdentityError } from './identity.error.js';

export class UnauthorizedError extends IdentityError {
  constructor(context?: Record<string, unknown>) {
    super(IdentityErrorCode.UNAUTHORIZED, context);
  }
}
