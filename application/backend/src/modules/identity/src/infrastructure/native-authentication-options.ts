import type { Database } from '@pleey/backend-database/runtime';
import { users } from '@pleey/backend-database/schema';
import {
  isPasswordInputWithinUtf8ByteLimit,
  PASSWORD_INPUT_MAX_UTF8_BYTES,
  PASSWORD_INPUT_MIN_LENGTH,
  type UserId,
} from '@pleey/domain/identity';
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { InitializeAuthenticatedSessionUseCase } from '../application/session/use-cases/initialize-authenticated-session-use-case.js';
import { AdministratorPolicy } from '../domain/services/administrator-policy.js';
import type { AuthenticationMutationPolicy } from '../domain/services/authentication-mutation-policy.js';
import type { AuthenticationConfiguration } from './authentication-configuration.js';
import { AuthenticationRequestLimits } from './authentication-request-limits.js';
import { authenticationSchemaOptions } from './authentication-schema-options.js';
import { guardedAuthenticationDatabase } from './guarded-authentication-database.js';
import type { NativePasswordService } from './native-password-service.js';

export interface NativeAuthenticationDependencies {
  readonly database: Database;
  readonly administrators: AdministratorPolicy;
  readonly requestLimits: AuthenticationRequestLimits;
  readonly initializeSession: InitializeAuthenticatedSessionUseCase;
  readonly mutations: AuthenticationMutationPolicy;
  readonly resetDelivery: ((userId: string, token: string, locale: string) => Promise<void>) | null;
  readonly reportFailure: () => void;
  readonly passwords: NativePasswordService;
}

/** One native credential, session and persistence policy for serving and maintenance entrypoints. */
export function nativeAuthenticationOptions(
  configuration: AuthenticationConfiguration,
  dependencies: NativeAuthenticationDependencies,
) {
  const { database, mutations, requestLimits, initializeSession } = dependencies;
  return {
    ...authenticationSchemaOptions,
    baseURL: configuration.publicOrigin,
    basePath: '/api/auth',
    secret: configuration.secret,
    trustedOrigins: [...configuration.trustedOrigins],
    advanced: {
      database: { generateId: () => uuidv7() },
      useSecureCookies: new URL(configuration.publicOrigin).protocol === 'https:',
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax' as const },
      ipAddress: { ipAddressHeaders: ['x-pleey-client-ip'] },
    },
    database: guardedAuthenticationDatabase(database, mutations),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_INPUT_MIN_LENGTH,
      maxPasswordLength: PASSWORD_INPUT_MAX_UTF8_BYTES,
      password: {
        hash: (password: string) => dependencies.passwords.hash(password),
        verify: ({ password, hash }: { password: string; hash: string }) =>
          dependencies.passwords.compare(password, hash),
      },
      resetPasswordTokenExpiresIn: configuration.resetTokenLifetimeSeconds,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: dependencies.resetDelivery
        ? async ({ user, token }: { user: { id: string }; token: string }, request?: Request) => {
            await dependencies.resetDelivery?.(
              user.id,
              token,
              request?.headers.get('accept-language')?.startsWith('fr') ? 'fr' : 'en',
            );
          }
        : undefined,
    },
    databaseHooks: {
      session: {
        create: {
          after: async (session: { userId: string }) => {
            const [user] = await database
              .select({ anonymous: users.isAnonymous })
              .from(users)
              .where(eq(users.id, session.userId));
            try {
              await initializeSession.execute(session.userId as UserId, user?.anonymous ?? null);
            } catch {
              throw new APIError('SERVICE_UNAVAILABLE', {
                code: 'WORKSPACE_PROVISIONING_FAILED',
                message: 'WORKSPACE_PROVISIONING_FAILED',
              });
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        const password =
          context.path === '/sign-up/email'
            ? context.body?.password
            : ['/reset-password', '/change-password'].includes(context.path)
              ? context.body?.newPassword
              : undefined;
        if (typeof password === 'string' && !isPasswordInputWithinUtf8ByteLimit(password)) {
          throw new APIError('BAD_REQUEST', { code: 'PASSWORD_TOO_LONG', message: 'PASSWORD_TOO_LONG' });
        }
        if (['/sign-in/email', '/sign-up/email', '/request-password-reset'].includes(context.path)) {
          const email = context.body?.email;
          if (typeof email === 'string' && email.length <= 320) await requestLimits.assert(context.path, email);
        } else if (['/change-password', '/change-email'].includes(context.path)) {
          const current = await getSessionFromCtx(context, { disableRefresh: true });
          if (current) await requestLimits.assert(context.path, current.user.email);
        }
      }),
    },
    // The native router otherwise uses its global logger for API errors, bypassing log().
    onAPIError: {
      onError: (error: unknown) => {
        if (!isAPIError(error) || error.statusCode >= 500) dependencies.reportFailure();
      },
    },
    logger: { level: 'error' as const, log: () => dependencies.reportFailure() },
  };
}
