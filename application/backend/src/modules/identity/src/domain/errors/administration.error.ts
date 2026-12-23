import { DomainError } from '@pleey/backend-primitives/errors';
import type { AdministrationErrorCode } from '../enums/administration-error-code.js';

export class AdministrationError extends DomainError<AdministrationErrorCode> {
  constructor(code: AdministrationErrorCode, context: Readonly<Record<string, unknown>>) {
    super({ code, messageKey: 'auth.errors.administrationFailed' }, context);
  }
}
