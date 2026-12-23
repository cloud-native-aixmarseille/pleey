import assert from 'node:assert/strict';
import { authSessions, authVerifications, users } from '@pleey/backend-database/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  AccountAdministrationOperation,
  AccountAdministrationResultKind,
} from '../application/administration/ports/account-administration.js';
import { ManageInstallationAccountsUseCase } from '../application/administration/use-cases/manage-installation-accounts-use-case.js';
import { RecoverInstallationAdministratorUseCase } from '../application/administration/use-cases/recover-installation-administrator-use-case.js';
import { InitializeAuthenticatedSessionUseCase } from '../application/session/use-cases/initialize-authenticated-session-use-case.js';
import { AccountRecoveryPolicy } from '../domain/services/account-recovery-policy.js';
import { AdministratorPolicy } from '../domain/services/administrator-policy.js';
import { AuthenticationMutationPolicy } from '../domain/services/authentication-mutation-policy.js';
import { AuthenticationRequestLimits } from '../infrastructure/authentication-request-limits.js';
import { NativeAuthenticationFixture } from '../test-utils/fixtures/integration/native-authentication.fixture.js';
import { NativeAccountAdministration } from './native-account-administration.js';
import { NativePasswordService } from './native-password-service.js';

describe('NativeAccountAdministration', () => {
  it.skipIf(!process.env.PLEEY_TEST_DATABASE_URL)(
    'uses short-lived native sessions and independently authorized recovery without SMTP or listeners',
    async () => {
      // This boundary exercises native Admin authority and reset redemption, not a second CLI identity engine.
      const fixture = new NativeAuthenticationFixture();
      try {
        await fixture.open(process.env.PLEEY_TEST_DATABASE_URL);
        const administrators = new AdministratorPolicy();
        const accounts = new NativeAccountAdministration(
          {
            publicOrigin: 'http://localhost:3000',
            trustedOrigins: ['http://localhost:3000'],
            secret: 'isolated-authentication-qualification-secret-with-no-deployment-value',
            resetTokenLifetimeSeconds: 1800,
          },
          {
            database: fixture.database,
            administrators,
            mutations: new AuthenticationMutationPolicy(administrators),
            requestLimits: new AuthenticationRequestLimits(
              fixture.database,
              'isolated-authentication-qualification-secret-with-no-deployment-value',
            ),
            passwords: new NativePasswordService(),
            initializeSession: new InitializeAuthenticatedSessionUseCase({ ensure: async () => {} }),
            reportFailure: () => {
              throw new Error('UNEXPECTED_ADMINISTRATION_FAILURE');
            },
          },
          new AccountRecoveryPolicy(),
        );
        const password = 'Synthetic-admin-password';
        // Same server-side API invoked by Better Auth's official create-admin command.
        const first = await accounts.authentication.api.createUser({
          body: {
            email: 'admin@example.test',
            name: 'First administrator',
            password,
            role: 'admin',
            data: { emailVerified: false },
          },
        });
        const operator = { email: first.user.email, password };
        const policy = new AccountRecoveryPolicy();
        const manage = new ManageInstallationAccountsUseCase(accounts, policy);
        const recovery = new RecoverInstallationAdministratorUseCase(accounts, policy);
        const created = await manage.execute(operator, {
          operation: AccountAdministrationOperation.CREATE,
          email: 'second@example.test',
          name: 'Second administrator',
          password,
        });
        if (created.kind !== AccountAdministrationResultKind.ACCOUNT) throw new Error('Expected created account');
        expect(
          (await fixture.database.select().from(users).where(eq(users.id, created.account.id)))[0].emailVerified,
        ).toBe(false);
        expect(await fixture.database.select().from(authSessions)).toEqual([]);
        await manage.execute(operator, {
          operation: AccountAdministrationOperation.DEMOTE,
          userId: created.account.id,
        });
        await expect(
          manage.execute(operator, { operation: AccountAdministrationOperation.DEMOTE, userId: first.user.id }),
        ).rejects.toMatchObject({
          body: { code: 'LAST_ENABLED_ADMINISTRATOR' },
        });
        expect(await fixture.database.select().from(authSessions)).toEqual([]);
        await expect(
          manage.execute(
            { email: created.account.email, password },
            { operation: AccountAdministrationOperation.LIST, offset: 0 },
          ),
        ).rejects.toThrow('ADMINISTRATOR_REQUIRED');
        expect(await fixture.database.select().from(authSessions)).toEqual([]);
        await expect(
          recovery.execute(first.user.id, { confirmed: false, reference: 'verified-case-01' }),
        ).rejects.toThrow('OWNERSHIP_PROOF_REQUIRED');
        expect(await fixture.database.select().from(authVerifications)).toEqual([]);
        const otherDevice = await accounts.authentication.api.signInEmail({ body: operator, asResponse: true });
        const ownership = { confirmed: true, reference: 'verified-case-01' };
        const issued = await recovery.execute(first.user.id, ownership);
        expect(issued.kind).toBe('recovery');
        expect(issued.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
        const token = new URLSearchParams(new URL(issued.url).hash.slice(1)).get('token');
        assert(token);
        await accounts.authentication.api.resetPassword({ body: { token, newPassword: 'Changed-admin-password' } });
        expect(await accounts.authentication.api.getSession({ headers: fixture.headers(otherDevice) })).toBeNull();
        await expect(
          accounts.authentication.api.resetPassword({ body: { token, newPassword: 'Another-admin-password' } }),
        ).rejects.toThrow();
        await expect(recovery.execute(created.account.id, ownership)).rejects.toThrow('RECOVERY_NOT_AVAILABLE');
        await manage.execute(
          { ...operator, password: 'Changed-admin-password' },
          { operation: AccountAdministrationOperation.SUSPEND, userId: created.account.id },
        );
        const assisted = await manage.execute(
          { ...operator, password: 'Changed-admin-password' },
          { operation: AccountAdministrationOperation.RECOVER, userId: created.account.id, ownership },
        );
        expect(assisted.kind).toBe('recovery');
        expect((await fixture.database.select().from(users).where(eq(users.id, created.account.id)))[0].banned).toBe(
          true,
        );
        await expect(
          manage.execute(
            { ...operator, password: 'Wrong-password' },
            { operation: AccountAdministrationOperation.LIST, offset: 0 },
          ),
        ).rejects.toThrow('ADMINISTRATOR_REQUIRED');
        expect(await fixture.database.select().from(authSessions)).toEqual([]);
      } finally {
        await fixture.close();
      }
    },
    15_000,
  );
});
