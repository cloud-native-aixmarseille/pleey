import { AccountRole } from '../enums/account-role.js';
import { AdministrationErrorCode } from '../enums/administration-error-code.js';
import { AdministrationError } from '../errors/administration.error.js';

export class AccountRecoveryPolicy {
  canRecover<T extends { readonly isAnonymous: boolean; readonly deletedAt: Date | null }>(
    account: T | undefined,
  ): account is T {
    return Boolean(account && !account.isAnonymous && !account.deletedAt);
  }

  canDeliver(
    account: { readonly isAnonymous: boolean; readonly deletedAt: Date | null; readonly email: string } | undefined,
    recipient: string,
  ): boolean {
    return this.canRecover(account) && account.email === recipient;
  }
  target<T extends { readonly role: string; readonly isAnonymous: boolean; readonly deletedAt: Date | null }>(
    account: T | undefined,
    deploymentRecovery: boolean,
  ): T {
    if (
      !this.canRecover(account) ||
      (deploymentRecovery && !account.role.split(',').includes(AccountRole.ADMINISTRATOR))
    )
      throw new AdministrationError(AdministrationErrorCode.RECOVERY_NOT_AVAILABLE, { operation: 'manageAccounts' });
    return account;
  }

  assertDelivery(
    expected: { readonly id: string; readonly email: string },
    current: { readonly id: string; readonly email: string },
  ): void {
    if (expected.id !== current.id || expected.email !== current.email)
      throw new AdministrationError(AdministrationErrorCode.RECOVERY_NOT_AVAILABLE, { operation: 'manageAccounts' });
  }

  assertOwnership(confirmation: { readonly confirmed: boolean; readonly reference: string }): void {
    // The operator verifies evidence outside Pleey. An address or deployment access alone is not proof.
    if (
      confirmation.confirmed !== true ||
      confirmation.reference.trim().length < 3 ||
      confirmation.reference.length > 200 ||
      [...confirmation.reference].some((character) => character.charCodeAt(0) < 32)
    ) {
      throw new AdministrationError(AdministrationErrorCode.OWNERSHIP_PROOF_REQUIRED, {
        operation: 'verifyOwnershipEvidence',
      });
    }
  }
}
