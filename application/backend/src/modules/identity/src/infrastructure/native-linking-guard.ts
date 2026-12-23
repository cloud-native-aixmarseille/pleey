import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import {
  AuthenticationTransferOutcome,
  CompleteAuthenticationTransferUseCase,
} from '../application/linking/use-cases/complete-authentication-transfer-use-case.js';

export const LINK_INTENT_HEADER = 'x-pleey-link-intent';

export function nativeLinkingGuard(
  completeTransfer: CompleteAuthenticationTransferUseCase,
  revokeSession: (headers: Headers, token: string) => Promise<void>,
): BetterAuthPlugin {
  return {
    id: 'pleey-participation-linking',
    hooks: {
      after: [
        {
          matcher: (context) => context.path === '/sign-in/email' || context.path === '/sign-up/email',
          handler: createAuthMiddleware(async (context) => {
            const source = await getSessionFromCtx(context, { disableRefresh: true });
            const target = context.context.newSession;
            const completion = await completeTransfer.execute(
              source
                ? { userId: source.user.id, sessionId: source.session.id, anonymous: Boolean(source.user.isAnonymous) }
                : null,
              target ? { anonymous: Boolean(target.user.isAnonymous) } : null,
              context.headers?.get(LINK_INTENT_HEADER) ?? null,
              AbortSignal.timeout(5_000),
            );
            if (completion.kind === AuthenticationTransferOutcome.PUBLISH_SESSION || !target) return;

            const targetHeaders = new Headers({
              origin: new URL(context.context.baseURL).origin,
              cookie:
                context.context.responseHeaders
                  ?.getSetCookie()
                  .map((cookie) => cookie.split(';')[0])
                  .join('; ') ?? '',
            });
            context.context.responseHeaders?.delete('set-cookie');
            context.context.responseHeaders?.delete('location');
            context.context.returned = undefined;
            try {
              await revokeSession(targetHeaders, target.session.token);
            } catch {
              // The unpublished native credential is never returned even if the database is unavailable.
              // It remains subject to native expiry; the original guest cookie stays in the browser.
              throw new APIError('SERVICE_UNAVAILABLE', {
                code: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
                message: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
              });
            }
            if (completion.kind === AuthenticationTransferOutcome.UNAVAILABLE)
              throw new APIError('SERVICE_UNAVAILABLE', {
                code: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
                message: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
              });
            return context.json({ status: 'identity-transfer-pending', transfer: completion.transfer });
          }),
        },
      ],
    },
  };
}
