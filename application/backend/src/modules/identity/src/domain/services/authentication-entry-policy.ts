import { CaptchaAction } from '@pleey/domain/identity';
import { AuthenticationOperation } from '../enums/authentication-operation.js';
import { IdentityTransferErrorCode } from '../enums/identity-transfer-error-code.js';
import { IdentityTransferError } from '../errors/identity-transfer.error.js';

export class AuthenticationEntryPolicy {
  decide(operation: AuthenticationOperation, currentAnonymous: boolean | null, validIntent: boolean) {
    const signingIn = operation === AuthenticationOperation.SIGN_IN || operation === AuthenticationOperation.SIGN_UP;
    if (
      (operation === AuthenticationOperation.GUEST && currentAnonymous !== null) ||
      (signingIn && currentAnonymous === false)
    )
      throw new IdentityTransferError(IdentityTransferErrorCode.SIGN_OUT_REQUIRED);
    const prepareTransfer = signingIn && currentAnonymous === true;
    if (prepareTransfer && !validIntent) throw new IdentityTransferError(IdentityTransferErrorCode.INTENT_REQUIRED);
    return {
      prepareTransfer,
      captcha:
        operation === AuthenticationOperation.SIGN_UP
          ? CaptchaAction.SIGNUP
          : operation === AuthenticationOperation.PASSWORD_RECOVERY
            ? CaptchaAction.PASSWORD_RECOVERY
            : null,
    };
  }
}
