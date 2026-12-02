import { IdentityErrorCode } from '../enums/identity-error-code.enum.js';
import { IdentityError } from './identity.error.js';

export class CaptchaUnavailableError extends IdentityError {
  constructor(context: Record<string, unknown>) {
    super(IdentityErrorCode.CAPTCHA_UNAVAILABLE, context);
  }
}
