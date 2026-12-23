import { DomainError } from '@pleey/backend-primitives/errors';
import type { AuthenticationMutationErrorCode } from '../enums/authentication-mutation-error-code.js';
export class AuthenticationMutationError extends DomainError<AuthenticationMutationErrorCode> {
  constructor(code: AuthenticationMutationErrorCode) {
    super({ code, messageKey: 'auth.errors.administrationFailed' }, { operation: 'changeIdentity' });
  }
}
