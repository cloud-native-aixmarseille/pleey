import { isDomainError, OperationalError } from '@pleey/backend-primitives/errors';
import { IdentityErrorCode } from '@pleey/domain/errors';
import { CaptchaAction } from '@pleey/domain/identity';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { anonymous } from 'better-auth/plugins';
import { v7 as uuidv7, validate as validUuid } from 'uuid';
import type { CaptchaPort } from '../application/captcha/ports/captcha.port.js';
import type { IdentityTransferStore } from '../application/linking/ports/identity-transfer.js';
import type { ProcessIdentityTransferUseCase } from '../application/linking/use-cases/process-identity-transfer-use-case.js';
import type { AuthenticationConfiguration } from './authentication-configuration.js';
import { type NativeAuthenticationDependencies, nativeAuthenticationOptions } from './native-authentication-options.js';
import { LINK_INTENT_HEADER, nativeLinkingGuard } from './native-linking-guard.js';

interface AuthenticationDependencies extends NativeAuthenticationDependencies {
  readonly transfers: IdentityTransferStore;
  readonly processTransfer: ProcessIdentityTransferUseCase;
  readonly captcha: CaptchaPort | null;
}

/** Registers native authentication and Pleey policy hooks; constructing it starts no clients. */
export function createAuthentication(
  configuration: AuthenticationConfiguration,
  dependencies: AuthenticationDependencies,
) {
  const { transfers } = dependencies;
  const options = nativeAuthenticationOptions(configuration, dependencies);
  let revokeSession: (headers: Headers, token: string) => Promise<void> = async () => {
    throw new OperationalError('AUTHENTICATION_NOT_INITIALIZED');
  };
  const auth = betterAuth({
    ...options,
    hooks: {
      before: createAuthMiddleware(async (context) => {
        await options.hooks.before(context);
        const creatingGuest = context.path === '/sign-in/anonymous';
        const signingIn = context.path === '/sign-in/email' || context.path === '/sign-up/email';
        if (creatingGuest || signingIn) {
          const current = await getSessionFromCtx(context, { disableRefresh: true });
          if (current && (creatingGuest || !current.user.isAnonymous)) {
            throw new APIError('CONFLICT', {
              code: 'SIGN_OUT_BEFORE_IDENTITY_SWITCH',
              message: 'SIGN_OUT_BEFORE_IDENTITY_SWITCH',
            });
          }
          if (current?.user.isAnonymous && signingIn) {
            const intentId = context.headers?.get(LINK_INTENT_HEADER);
            if (!intentId || !validUuid(intentId))
              throw new APIError('BAD_REQUEST', {
                code: 'IDENTITY_TRANSFER_INTENT_REQUIRED',
                message: 'IDENTITY_TRANSFER_INTENT_REQUIRED',
              });
            try {
              await transfers.prepare({ userId: current.user.id, sessionId: current.session.id }, intentId);
            } catch {
              throw new APIError('CONFLICT', {
                code: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
                message: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
              });
            }
          }
        }
        const captchaAction =
          context.path === '/sign-up/email'
            ? CaptchaAction.SIGNUP
            : context.path === '/request-password-reset'
              ? CaptchaAction.PASSWORD_RECOVERY
              : null;
        if (captchaAction && dependencies.captcha && (context.request || context.headers)) {
          try {
            await dependencies.captcha.verify(
              captchaAction,
              context.headers?.get('x-pleey-captcha') ?? '',
              context.headers?.get('x-pleey-client-ip') ?? 'unknown',
            );
          } catch (error) {
            const code =
              isDomainError(error) &&
              (error.code === IdentityErrorCode.CAPTCHA_INVALID ||
                error.code === IdentityErrorCode.CAPTCHA_RATE_LIMITED)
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
      nativeLinkingGuard(transfers, dependencies.processTransfer, (headers, token) => revokeSession(headers, token)),
    ],
  });
  revokeSession = async (headers, token) => {
    await auth.api.revokeSession({ headers, body: { token } });
  };
  return auth;
}

export type NativeAuthentication = ReturnType<typeof createAuthentication>;
