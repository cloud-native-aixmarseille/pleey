import type { IdentityTransferStore } from '../../linking/ports/identity-transfer.js';
import type { PasswordResetDelivery } from '../../recovery/ports/password-reset-delivery.js';
import type { GuestRetirement } from '../ports/guest-retirement.js';

export class MaintainIdentitiesUseCase {
  constructor(
    private readonly transfers: IdentityTransferStore,
    private readonly retirement: GuestRetirement,
    private readonly recovery: PasswordResetDelivery,
  ) {}

  async execute(signal: AbortSignal): Promise<void> {
    for (let batch = 0; batch < 10; batch++) {
      signal.throwIfAborted();
      const expired = await this.transfers.expire(100);
      const accepted = await this.retirement.acceptCandidates(100);
      if (expired < 100 && accepted < 100) break;
    }
    signal.throwIfAborted();
    await this.retirement.reconcilePending(100);
    await this.recovery.removeExpired();
  }
}
