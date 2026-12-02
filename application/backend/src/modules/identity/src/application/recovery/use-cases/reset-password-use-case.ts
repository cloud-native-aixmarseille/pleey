import { Inject, Injectable } from '@nestjs/common';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { IDENTITY_ERROR_DEFINITIONS, IdentityErrorCode } from '../../../domain/enums/identity-error-code.enum.js';
import { PasswordTooShortError } from '../../../domain/errors/password-too-short.error.js';
import {
  type PasswordRecoveryPort,
  PasswordRecoveryPortProvider,
} from '../../../domain/ports/password-recovery.port.js';
import { type RecoveryToken, RecoveryTokenProvider } from '../../../domain/ports/recovery-token.js';
import { PasswordService } from '../../../domain/services/password-service.js';

@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @Inject(PasswordRecoveryPortProvider) private readonly recovery: PasswordRecoveryPort,
    @Inject(RecoveryTokenProvider) private readonly tokens: RecoveryToken,
    private readonly passwords: PasswordService,
  ) {}

  async execute(token: string, password: string): Promise<void> {
    if (!this.passwords.isValidPassword(password)) {
      throw new PasswordTooShortError({ reason: 'passwordPolicy' });
    }
    const passwordHash = await this.passwords.hash(password);
    const consumed =
      /^[a-f0-9]{64}$/.test(token) && (await this.recovery.consumeToken(this.tokens.digest(token), passwordHash));
    if (!consumed) {
      throw createDomainError(IDENTITY_ERROR_DEFINITIONS[IdentityErrorCode.INVALID_RESET_TOKEN], {
        reason: 'invalidOrExpiredResetToken',
      });
    }
  }
}
