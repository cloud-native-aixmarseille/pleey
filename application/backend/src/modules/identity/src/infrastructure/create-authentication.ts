import { isDomainError, OperationalError } from '@pleey/backend-primitives/errors';
import { IdentityErrorCode } from '@pleey/domain/errors';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { anonymous } from 'better-auth/plugins';
import { v7 as uuidv7, validate as validUuid } from 'uuid';
import type { IdentityTransferStore } from '../application/linking/ports/identity-transfer.js';
import { CompleteAuthenticationTransferUseCase } from '../application/linking/use-cases/complete-authentication-transfer-use-case.js';
import { PrepareAuthenticationUseCase } from '../application/session/use-cases/prepare-authentication-use-case.js';
import { AuthenticationOperation } from '../domain/enums/authentication-operation.js';
import { IdentityTransferErrorCode } from '../domain/enums/identity-transfer-error-code.js';
import { IdentityTransferError } from '../domain/errors/identity-transfer.error.js';
import type { AuthenticationConfiguration } from './authentication-configuration.js';
import { type NativeAuthenticationDependencies, nativeAuthenticationOptions } from './native-authentication-options.js';
import { LINK_INTENT_HEADER, nativeLinkingGuard } from './native-linking-guard.js';

interface AuthenticationDependencies extends NativeAuthenticationDependencies {
  readonly transfers: IdentityTransferStore;
  readonly prepare: PrepareAuthenticationUseCase;
  readonly completeTransfer: CompleteAuthenticationTransferUseCase;
}

/** Registers native authentication and Pleey policy hooks; constructing it starts no clients. */
export function createAuthentication(
  configuration: AuthenticationConfiguration,
  dependencies: AuthenticationDependencies,
) {
  const { transfers, prepare, completeTransfer } = dependencies;
  const options = nativeAuthenticationOptions(configuration, dependencies);
  let revokeSession: (headers: Headers, token: string) => Promise<void> = async () => {
    throw new OperationalError('AUTHENTICATION_NOT_INITIALIZED');
  };
  const auth = betterAuth({
    ...options,
    hooks: {
      before: createAuthMiddleware(async (context) => {
        await options.hooks.before(context);
        const operations: Readonly<Record<string, AuthenticationOperation>> = {
          '/sign-in/anonymous': AuthenticationOperation.GUEST,
          '/sign-in/email': AuthenticationOperation.SIGN_IN,
          '/sign-up/email': AuthenticationOperation.SIGN_UP,
          '/request-password-reset': AuthenticationOperation.PASSWORD_RECOVERY,
        };
        const operation = operations[context.path] ?? AuthenticationOperation.OTHER;
        const current = [
          AuthenticationOperation.GUEST,
          AuthenticationOperation.SIGN_IN,
          AuthenticationOperation.SIGN_UP,
        ].includes(operation)
          ? await getSessionFromCtx(context, { disableRefresh: true })
          : null;
        const intentId = context.headers?.get(LINK_INTENT_HEADER) ?? null;
        try {
          await prepare.execute({
            operation,
            current: current
              ? { userId: current.user.id, sessionId: current.session.id, anonymous: Boolean(current.user.isAnonymous) }
              : null,
            intentId,
            validIntent: Boolean(intentId && validUuid(intentId)),
            captcha:
              context.request || context.headers
                ? {
                    token: context.headers?.get('x-pleey-captcha') ?? '',
                    ip: context.headers?.get('x-pleey-client-ip') ?? 'unknown',
                  }
                : null,
          });
        } catch (error) {
          if (error instanceof IdentityTransferError)
            throw new APIError(error.code === IdentityTransferErrorCode.INTENT_REQUIRED ? 'BAD_REQUEST' : 'CONFLICT', {
              code: error.code,
              message: error.code,
            });
          const code =
            isDomainError(error) &&
            (error.code === IdentityErrorCode.CAPTCHA_INVALID || error.code === IdentityErrorCode.CAPTCHA_RATE_LIMITED)
              ? error.code
              : IdentityErrorCode.CAPTCHA_UNAVAILABLE;
          throw new APIError(
            code === IdentityErrorCode.CAPTCHA_INVALID
              ? 'BAD_REQUEST'
              : code === IdentityErrorCode.CAPTCHA_RATE_LIMITED
                ? 'TOO_MANY_REQUESTS'
                : 'SERVICE_UNAVAILABLE',
            { code, message: code },
          );
        }
      }),
    },
    plugins: [
      anonymous({
        disableDeleteAnonymousUser: true,
        generateName: () => `guest-${uuidv7()}`,
        onLinkAccount: async ({ anonymousUser, newUser, ctx }) => {
          const intentId = ctx.headers?.get(LINK_INTENT_HEADER);
          try {
            if (!intentId) throw new OperationalError('IDENTITY_TRANSFER_INTENT_REQUIRED');
            await transfers.verify({
              intentId,
              source: { userId: anonymousUser.user.id, sessionId: anonymousUser.session.id },
              target: { userId: newUser.user.id, sessionId: newUser.session.id },
            });
          } catch {
            throw new APIError('CONFLICT', {
              code: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
              message: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
            });
          }
        },
      }),
      options.plugins[1],
      nativeLinkingGuard(completeTransfer, (headers, token) => revokeSession(headers, token)),
    ],
  });
  revokeSession = async (headers, token) => {
    await auth.api.revokeSession({ headers, body: { token } });
  };
  return auth;
}

export type NativeAuthentication = ReturnType<typeof createAuthentication>;
