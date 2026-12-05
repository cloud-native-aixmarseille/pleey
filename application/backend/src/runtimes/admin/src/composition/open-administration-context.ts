import { AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConfiguration } from '@pleey/backend-database/configuration';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';
import { createDatabase } from '@pleey/backend-database/runtime';
import {
  ManageInstallationAccountsUseCase,
  RecoverInstallationAdministratorUseCase,
} from '@pleey/backend-identity/application';
import { IdentityConfiguration } from '@pleey/backend-identity/configuration';
import { AccountRecoveryPolicy, AdministratorPolicy } from '@pleey/backend-identity/domain';
import {
  AuthenticationRequestLimits,
  NativeAccountAdministration,
  NativePasswordService,
} from '@pleey/backend-identity/infrastructure';
import { DefaultWorkspaceService } from '@pleey/backend-workspaces/application';
import { DrizzleDefaultWorkspacePersistence } from '@pleey/backend-workspaces/infrastructure';

/** Maintenance owns one bounded pool and starts no listeners, schedulers or job consumers. */
export async function openAdministrationContext(environment = new AppEnvironment()) {
  const identity = new IdentityConfiguration(environment).read({ captcha: false });
  const database = createDatabase({ ...readDatabaseConfiguration(environment), maxConnections: 2 });
  try {
    await new DatabaseReadiness(database).wait({ timeoutMs: 15_000 });
    const accounts = new NativeAccountAdministration(identity.authentication, {
      database,
      administrators: new AdministratorPolicy(),
      requestLimits: new AuthenticationRequestLimits(database, identity.authentication.secret),
      passwords: new NativePasswordService(),
      workspaces: new DefaultWorkspaceService(new DrizzleDefaultWorkspacePersistence(database)),
      reportFailure: () => process.stderr.write('ADMINISTRATION_OPERATION_FAILED\n'),
    });
    const policy = new AccountRecoveryPolicy();
    return {
      accounts,
      manage: new ManageInstallationAccountsUseCase(accounts, policy),
      recover: new RecoverInstallationAdministratorUseCase(accounts, policy),
      close: async () => {
        try {
          await accounts.signOut();
        } finally {
          await database.$client.end();
        }
      },
    };
  } catch (error) {
    await database.$client.end();
    throw error;
  }
}
