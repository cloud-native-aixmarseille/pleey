import type { AuthenticationOperation } from '../../../domain/enums/authentication-operation.js';
import { IdentityTransferErrorCode } from '../../../domain/enums/identity-transfer-error-code.js';
import { IdentityTransferError } from '../../../domain/errors/identity-transfer.error.js';
import { AuthenticationEntryPolicy } from '../../../domain/services/authentication-entry-policy.js';
import type { IdentityAuthority } from '../../../domain/types/identity-transfer.js';
import type { CaptchaPort } from '../../captcha/ports/captcha.port.js';
import type { IdentityTransferStore } from '../../linking/ports/identity-transfer.js';

export class PrepareAuthenticationUseCase {
  constructor(
    private readonly policy: AuthenticationEntryPolicy,
    private readonly transfers: IdentityTransferStore,
    private readonly captcha: CaptchaPort | null,
  ) {}

  async execute(input: {
    readonly operation: AuthenticationOperation;
    readonly current: (IdentityAuthority & { readonly anonymous: boolean }) | null;
    readonly intentId: string | null;
    readonly validIntent: boolean;
    readonly captcha: { readonly token: string; readonly ip: string } | null;
  }): Promise<void> {
    const decision = this.policy.decide(input.operation, input.current?.anonymous ?? null, input.validIntent);
    if (decision.prepareTransfer && input.current && input.intentId) {
      try {
        await this.transfers.prepare(input.current, input.intentId);
      } catch {
        throw new IdentityTransferError(IdentityTransferErrorCode.RECONCILIATION_REQUIRED);
      }
    }
    if (decision.captcha && this.captcha && input.captcha)
      await this.captcha.verify(decision.captcha, input.captcha.token, input.captcha.ip);
  }
}
