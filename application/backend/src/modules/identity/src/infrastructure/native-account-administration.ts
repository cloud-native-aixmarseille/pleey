import { authVerifications, users } from '@pleey/backend-database/schema';
import { betterAuth } from 'better-auth';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  type AccountAdministration,
  type AccountAdministrationCommand,
  AccountAdministrationOperation,
  type AccountAdministrationResult,
  AccountAdministrationResultKind,
  type AdministeredAccount,
  type AdministratorCredentials,
  type AdministratorRecovery,
} from '../application/administration/ports/account-administration.js';
import { AdministrationErrorCode } from '../domain/enums/administration-error-code.js';
import { AdministrationError } from '../domain/errors/administration.error.js';
import type { AuthenticationConfiguration } from './authentication-configuration.js';
import { type NativeAuthenticationDependencies, nativeAuthenticationOptions } from './native-authentication-options.js';

/** Native Admin APIs own account actions. This adapter holds only the current CLI invocation's cookie. */
export class NativeAccountAdministration implements AccountAdministration, AdministratorRecovery {
  readonly authentication;
  private readonly options;
  private headers: Headers | null = null;

  constructor(
    private readonly configuration: AuthenticationConfiguration,
    private readonly dependencies: Omit<NativeAuthenticationDependencies, 'resetDelivery'>,
  ) {
    this.options = nativeAuthenticationOptions(configuration, { ...dependencies, resetDelivery: null });
    this.authentication = betterAuth(this.options);
  }

  async signIn(credentials: AdministratorCredentials): Promise<void> {
    if (this.headers)
      throw new AdministrationError(AdministrationErrorCode.ADMINISTRATION_FAILED, { operation: 'manageAccounts' });
    const response = await this.authentication.api.signInEmail({ body: credentials, asResponse: true });
    // Retain a possibly committed session before checking the response, so finally can revoke it.
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    if (cookie) this.headers = new Headers({ cookie, origin: this.configuration.publicOrigin });
    if (!response.ok || !this.headers)
      throw new AdministrationError(AdministrationErrorCode.ADMINISTRATOR_REQUIRED, { operation: 'manageAccounts' });
    const current = await this.authentication.api.getSession({ headers: this.headers });
    if (
      !current ||
      !this.dependencies.administrators.isEnabled({
        role: current.user.role ?? 'user',
        banned: current.user.banned ?? false,
        isAnonymous: current.user.isAnonymous ?? false,
        deletedAt: current.user.deletedAt ? new Date(current.user.deletedAt) : null,
      })
    )
      throw new AdministrationError(AdministrationErrorCode.ADMINISTRATOR_REQUIRED, { operation: 'manageAccounts' });
  }

  async signOut(): Promise<void> {
    const headers = this.headers;
    this.headers = null;
    if (headers) {
      try {
        await this.authentication.api.signOut({ headers });
      } catch {
        this.dependencies.reportFailure();
      }
    }
  }

  async execute(command: AccountAdministrationCommand): Promise<AccountAdministrationResult> {
    const headers = this.currentHeaders();
    const api = this.authentication.api;
    switch (command.operation) {
      case AccountAdministrationOperation.LIST: {
        const result = await api.listUsers({
          headers,
          query: {
            limit: 100,
            offset: command.offset,
            sortBy: 'createdAt',
            sortDirection: 'asc',
            filterField: 'isAnonymous',
            filterValue: false,
            filterOperator: 'eq',
          },
        });
        return {
          kind: AccountAdministrationResultKind.ACCOUNTS,
          accounts: result.users.map((user) => this.present(user)),
          total: result.total,
        };
      }
      case AccountAdministrationOperation.CREATE: {
        const result = await api.createUser({
          headers,
          body: {
            email: command.email,
            name: command.name,
            password: command.password,
            role: 'admin',
            data: { emailVerified: false },
          },
        });
        return { kind: AccountAdministrationResultKind.ACCOUNT, account: this.present(result.user) };
      }
      case AccountAdministrationOperation.PROMOTE:
      case AccountAdministrationOperation.DEMOTE: {
        const result = await api.setRole({
          headers,
          body: {
            userId: command.userId,
            role: command.operation === AccountAdministrationOperation.PROMOTE ? 'admin' : 'user',
          },
        });
        return { kind: AccountAdministrationResultKind.ACCOUNT, account: this.present(result.user) };
      }
      case AccountAdministrationOperation.SUSPEND:
        await api.banUser({ headers, body: { userId: command.userId } });
        return { kind: AccountAdministrationResultKind.COMPLETED };
      case AccountAdministrationOperation.REACTIVATE:
        await api.unbanUser({ headers, body: { userId: command.userId } });
        return { kind: AccountAdministrationResultKind.COMPLETED };
      case AccountAdministrationOperation.RECOVER:
        return this.issueRecovery(command.userId, false);
    }
  }

  recover(userId: string) {
    return this.issueRecovery(userId, true);
  }

  private async issueRecovery(
    userId: string,
    deploymentRecovery: boolean,
  ): Promise<AccountAdministrationResult & { kind: AccountAdministrationResultKind.RECOVERY }> {
    const database = this.dependencies.database;
    const inspect = async () => {
      if (!deploymentRecovery)
        await this.authentication.api.getUser({ headers: this.currentHeaders(), query: { id: userId } });
      const [target] = await database
        .select()
        .from(users)
        .where(and(eq(users.id, userId), eq(users.isAnonymous, false), isNull(users.deletedAt)));
      if (!target || (deploymentRecovery && !target.role.split(',').includes('admin')))
        throw new AdministrationError(AdministrationErrorCode.RECOVERY_NOT_AVAILABLE, { operation: 'manageAccounts' });
      return target;
    };
    const target = await inspect();
    const delivery: { value: { token: string; expiresAt: Date } | null } = { value: null };
    // This local-only callback exists for one authorized invocation. Public HTTP uses its own delivery configuration.
    const recovery = betterAuth(
      nativeAuthenticationOptions(this.configuration, {
        ...this.dependencies,
        resetDelivery: async (targetId, token) => {
          if (targetId !== target.id)
            throw new AdministrationError(AdministrationErrorCode.RECOVERY_NOT_AVAILABLE, {
              operation: 'manageAccounts',
            });
          const current = await inspect();
          if (current.email !== target.email)
            throw new AdministrationError(AdministrationErrorCode.RECOVERY_NOT_AVAILABLE, {
              operation: 'manageAccounts',
            });
          const [proof] = await database
            .select({ expiresAt: authVerifications.expiresAt })
            .from(authVerifications)
            .where(
              and(
                eq(authVerifications.identifier, `reset-password:${token}`),
                eq(authVerifications.value, target.id),
                gt(authVerifications.expiresAt, sql`clock_timestamp()`),
              ),
            );
          if (!proof)
            throw new AdministrationError(AdministrationErrorCode.RECOVERY_NOT_AVAILABLE, {
              operation: 'manageAccounts',
            });
          delivery.value = { token, expiresAt: proof.expiresAt };
        },
      }),
    );
    await recovery.api.requestPasswordReset({ body: { email: target.email } });
    const delivered = delivery.value;
    if (!delivered)
      throw new AdministrationError(AdministrationErrorCode.RECOVERY_NOT_AVAILABLE, { operation: 'manageAccounts' });
    const url = new URL('/identity/reset-password', this.configuration.publicOrigin);
    url.hash = new URLSearchParams({ token: delivered.token }).toString();
    return { kind: AccountAdministrationResultKind.RECOVERY, url: url.toString(), expiresAt: delivered.expiresAt };
  }

  private currentHeaders() {
    if (!this.headers)
      throw new AdministrationError(AdministrationErrorCode.ADMINISTRATOR_REQUIRED, { operation: 'manageAccounts' });
    return this.headers;
  }

  private present(user: {
    id: string;
    email: string;
    name: string;
    role?: string | null;
    banned?: boolean | null;
  }): AdministeredAccount {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role ?? 'user',
      suspended: user.banned ?? false,
    };
  }
}
