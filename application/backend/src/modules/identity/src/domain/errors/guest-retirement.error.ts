import { DomainError } from '@pleey/backend-primitives/errors';
import type { GuestRetirementErrorCode } from '../enums/guest-retirement-error-code.js';

export class GuestRetirementError extends DomainError<GuestRetirementErrorCode> {
  constructor(code: GuestRetirementErrorCode) {
    super({ code, messageKey: 'auth.errors.guestRetirementUnavailable' }, { operation: 'retireGuest' });
  }
}
