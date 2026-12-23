import {
  type IdentityAccessResult,
  IdentityAccessResultKind,
  type IdentityLinking,
} from '../entities/identity-linking';
import { AuthError } from '../errors/auth-error';
import { AuthErrorCode } from '../errors/auth-error-code';

export enum IdentityOperationResultKind {
  LINK_STATE = 'link-state',
  SIGNED_OUT = 'signed-out',
}
export type IdentityWorkflowResult =
  | IdentityAccessResult
  | { readonly kind: IdentityOperationResultKind.LINK_STATE; readonly transfer: IdentityLinking }
  | { readonly kind: IdentityOperationResultKind.SIGNED_OUT };

export class IdentityLinkingPolicy {
  preserveLink(
    previous: {
      readonly intentId: string | null;
      readonly linkSessionId: string | null;
      readonly linking: IdentityLinking | null;
    },
    intentId: string,
    sessionId: string,
  ): IdentityLinking | null {
    return previous.intentId === intentId && previous.linkSessionId === sessionId ? previous.linking : null;
  }

  completion(
    operationId: string,
    result: IdentityWorkflowResult,
    previous: { readonly intentId: string | null; readonly linkSessionId: string | null },
  ) {
    const linked = 'transfer' in result;
    return {
      completed: {
        id: operationId,
        ...(result.kind === IdentityAccessResultKind.LINKING
          ? { error: new AuthError(AuthErrorCode.LINK_PENDING, { operation: 'identityLinking' }) }
          : {}),
      },
      linking: linked ? result.transfer : null,
      intentId: linked ? previous.intentId : null,
      linkSessionId: linked ? previous.linkSessionId : null,
      operation: null,
    };
  }
}
