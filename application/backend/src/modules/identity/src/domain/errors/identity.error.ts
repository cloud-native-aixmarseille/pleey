import { DomainError } from '@pleey/backend-primitives/errors';
import { IDENTITY_ERROR_DEFINITIONS, IdentityErrorCode } from '../enums/identity-error-code.enum.js';

export abstract class IdentityError extends DomainError<IdentityErrorCode> {
  protected constructor(code: IdentityErrorCode, context?: Record<string, unknown>) {
    super(IDENTITY_ERROR_DEFINITIONS[code], context);
  }
}
