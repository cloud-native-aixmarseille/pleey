import { AccountRecoveryPolicy } from '../../../domain/services/account-recovery-policy.js';
import {
  type AccountAdministration,
  type AccountAdministrationCommand,
  AccountAdministrationOperation,
  type AdministratorCredentials,
} from '../ports/account-administration.js';

export class ManageInstallationAccountsUseCase {
  constructor(
    private readonly accounts: AccountAdministration,
    private readonly recovery: AccountRecoveryPolicy,
  ) {}

  async execute(credentials: AdministratorCredentials, command: AccountAdministrationCommand) {
    if (command.operation === AccountAdministrationOperation.RECOVER) this.recovery.assertOwnership(command.ownership);
    try {
      await this.accounts.signIn(credentials);
      return await this.accounts.execute(command);
    } finally {
      // Failed sign-in or a subsequent authorization failure never enters bootstrap or local recovery.
      await this.accounts.signOut();
    }
  }
}
