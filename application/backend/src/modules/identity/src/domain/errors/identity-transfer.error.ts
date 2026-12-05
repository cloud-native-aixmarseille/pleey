import { DomainError } from '@pleey/backend-primitives/errors';
import type { IdentityTransferErrorCode } from '../enums/identity-transfer-error-code.js';

export class IdentityTransferError extends DomainError<IdentityTransferErrorCode> {
  constructor(code: IdentityTransferErrorCode) {
    super({ code, messageKey: 'auth.errors.identityTransferUnavailable' }, { operation: 'transferIdentity' });
  }
}
