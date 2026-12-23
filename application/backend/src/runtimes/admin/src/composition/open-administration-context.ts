import { AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConfiguration } from '@pleey/backend-database/configuration';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';
import { createDatabase } from '@pleey/backend-database/runtime';
import {
  InitializeAuthenticatedSessionUseCase,
  ManageInstallationAccountsUseCase,
  RecoverInstallationAdministratorUseCase,
} from '@pleey/backend-identity/application';
import { IdentityConfiguration } from '@pleey/backend-identity/configuration';
import { AccountAccessPolicy } from '@pleey/backend-identity/contracts';
import {
  AccountRecoveryPolicy,
  AdministratorPolicy,
  AuthenticationMutationPolicy,
} from '@pleey/backend-identity/domain';
import {
  AuthenticationRequestLimits,
  NativeAccountAdministration,
  NativePasswordService,
} from '@pleey/backend-identity/infrastructure';
import { DefaultWorkspacePolicy } from '@pleey/backend-workspaces/api';
import { DefaultWorkspaceService } from '@pleey/backend-workspaces/application';
import { DrizzleDefaultWorkspacePersistence } from '@pleey/backend-workspaces/infrastructure';

/** Maintenance owns one bounded pool and starts no listeners, schedulers or job consumers. */
export async function openAdministrationContext(environment = new AppEnvironment()) {
  const identity = new IdentityConfiguration(environment).read({ captcha: false });
  const database = createDatabase({ ...readDatabaseConfiguration(environment), maxConnections: 2 });
  try {
    await new DatabaseReadiness(database).wait({ timeoutMs: 15_000 });
    const policy = new AccountRecoveryPolicy();
    const administrators = new AdministratorPolicy();
    const accounts = new NativeAccountAdministration(
      identity.authentication,
      {
        database,
        administrators,
        mutations: new AuthenticationMutationPolicy(administrators),
        requestLimits: new AuthenticationRequestLimits(database, identity.authentication.secret),
        passwords: new NativePasswordService(),
        initializeSession: new InitializeAuthenticatedSessionUseCase(
          new DefaultWorkspaceService(
            new DrizzleDefaultWorkspacePersistence(database, new AccountAccessPolicy()),
            new DefaultWorkspacePolicy(),
          ),
        ),
        reportFailure: () => process.stderr.write('ADMINISTRATION_OPERATION_FAILED\n'),
      },
      policy,
    );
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
