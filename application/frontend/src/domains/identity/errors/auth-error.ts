import { DomainError } from '../../shared/errors/domain-error';
import { AUTH_ERROR_DEFINITIONS, AuthErrorCode } from './auth-error-code';

export class AuthError extends DomainError<AuthErrorCode> {
  constructor(code: AuthErrorCode, context?: Record<string, unknown>) {
    super(AUTH_ERROR_DEFINITIONS[code], context);
  }
}
