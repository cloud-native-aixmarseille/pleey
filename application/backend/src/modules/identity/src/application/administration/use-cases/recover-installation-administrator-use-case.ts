import { AccountRecoveryPolicy } from '../../../domain/services/account-recovery-policy.js';
import type { AdministratorRecovery, OwnershipConfirmation } from '../ports/account-administration.js';

/** Explicit trusted-deployment recovery, separate from ordinary native administrator sign-in. */
export class RecoverInstallationAdministratorUseCase {
  constructor(
    private readonly recovery: AdministratorRecovery,
    private readonly policy: AccountRecoveryPolicy,
  ) {}
  async execute(userId: string, ownership: OwnershipConfirmation) {
    this.policy.assertOwnership(ownership);
    return this.recovery.recover(userId);
  }
}
