import { OperationalError } from '@pleey/backend-primitives/errors';
import { IdentityTransferState } from '@pleey/domain/identity';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import type { IdentityTransferStore } from '../application/linking/ports/identity-transfer.js';
import type { ProcessIdentityTransferUseCase } from '../application/linking/use-cases/process-identity-transfer-use-case.js';
import type { IdentityTransferView } from '../domain/types/identity-transfer.js';

export const LINK_INTENT_HEADER = 'x-pleey-link-intent';

export function nativeLinkingGuard(
  transfers: IdentityTransferStore,
  processTransfer: ProcessIdentityTransferUseCase,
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
            if (!source?.user.isAnonymous || !target || target.user.isAnonymous) return;
            const intentId = context.headers?.get(LINK_INTENT_HEADER);
            let view: IdentityTransferView | undefined;
            try {
              if (!intentId) throw new OperationalError('IDENTITY_TRANSFER_PROOF_MISSING');
              await processTransfer.execute(intentId, AbortSignal.timeout(5_000));
              view = await transfers.read({ userId: source.user.id, sessionId: source.session.id }, intentId);
              if (view.state === IdentityTransferState.COMPLETED) return;
            } catch {
              // A native sign-in may have committed even when a later hook failed. Never expose its
              // target cookie/token as a successful identity switch before the transfer is settled.
            }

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
            if (!view)
              throw new APIError('SERVICE_UNAVAILABLE', {
                code: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
                message: 'IDENTITY_TRANSFER_RECONCILIATION_REQUIRED',
              });
            return context.json({ status: 'identity-transfer-pending', transfer: view });
          }),
        },
      ],
    },
  };
}
