import { IdentityErrorCode } from '../enums/identity-error-code.enum.js';
import { IdentityError } from './identity.error.js';

export class UserAlreadyExistsError extends IdentityError {
  constructor(context?: Record<string, unknown>) {
    super(IdentityErrorCode.USER_ALREADY_EXISTS, context);
  }
}
