import { installationState } from '@pleey/backend-database/schema';
import type { TestDatabase } from '@pleey/backend-database/testing';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { betterAuth } from 'better-auth';
import { v7 as uuidv7 } from 'uuid';
import { AdministratorPolicy } from '../../../domain/services/administrator-policy.js';
import { AuthenticationMutationPolicy } from '../../../domain/services/authentication-mutation-policy.js';
import { authenticationSchemaOptions } from '../../../infrastructure/authentication-schema-options.js';
import { guardedAuthenticationDatabase } from '../../../infrastructure/guarded-authentication-database.js';

export class NativeAuthenticationFixture {
  private readonly native = new NativeDatabaseFixture();
  database!: TestDatabase;
  resetLinks: { userId: string; token: string }[] = [];
  onResetDelivery?: (userId: string, token: string) => Promise<void>;
  beforeUserUpdate?: () => Promise<void>;

  constructor(private readonly publicOrigin = 'http://localhost:3000') {}

  async open(url?: string, maxConnections = 2) {
    this.database = await this.native.open(url, 'current', maxConnections);
    await this.database.insert(installationState).values({ id: 1, dataReady: true });
    return betterAuth({
      ...authenticationSchemaOptions,
      baseURL: this.publicOrigin,
      secret: 'isolated-authentication-qualification-secret-with-no-deployment-value',
      advanced: { database: { generateId: () => uuidv7() } },
      database: guardedAuthenticationDatabase(
        this.database,
        new AuthenticationMutationPolicy(new AdministratorPolicy()),
      ),
      databaseHooks: {
        user: {
          update: {
            before: async (data) => {
              await this.beforeUserUpdate?.();
              return { data };
            },
          },
        },
      },
      emailAndPassword: {
        enabled: true,
        resetPasswordTokenExpiresIn: 30 * 60,
        revokeSessionsOnPasswordReset: true,
        sendResetPassword: async ({ user, token }) => {
          this.resetLinks.push({ userId: user.id, token });
          await this.onResetDelivery?.(user.id, token);
        },
      },
      logger: { disabled: true },
    });
  }

  headers(response: Response): Headers {
    return new Headers({
      origin: this.publicOrigin,
      cookie: response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(';')[0])
        .join('; '),
    });
  }

  close() {
    return this.native.close();
  }
}
