import { assign, fromPromise, setup } from 'xstate';
import {
  type IdentityAccessResult,
  IdentityAccessResultKind,
  type IdentityLinking,
} from '../../domains/identity/entities/identity-linking';
import { AuthError } from '../../domains/identity/errors/auth-error';
import { AuthErrorCode } from '../../domains/identity/errors/auth-error-code';

export type IdentityWorkflowResult =
  | IdentityAccessResult
  | { readonly kind: 'link-state'; readonly transfer: IdentityLinking }
  | { readonly kind: 'signed-out' };
interface IdentityOperation {
  readonly id: string;
  readonly execute: () => Promise<IdentityWorkflowResult>;
}
interface IdentityWorkflowContext {
  readonly operation: IdentityOperation | null;
  readonly intentId: string | null;
  readonly linkSessionId: string | null;
  readonly completed: { readonly id: string; readonly error?: unknown } | null;
  readonly linking: IdentityLinking | null;
}

/** Product coordination only. Credentials and current session state remain in Better Auth. */
export const identityWorkflow = setup({
  types: {
    context: {} as IdentityWorkflowContext,
    events: {} as
      | { type: 'RUN'; operation: IdentityOperation }
      | { type: 'PREPARE_LINK'; id: string; sessionId: string },
  },
  actors: { execute: fromPromise<IdentityWorkflowResult, IdentityOperation>(({ input }) => input.execute()) },
}).createMachine({
  id: 'identity-workflow',
  initial: 'ready',
  context: { operation: null, completed: null, linking: null, intentId: null, linkSessionId: null },
  on: {
    PREPARE_LINK: {
      actions: assign({
        intentId: ({ event }) => event.id,
        linkSessionId: ({ event }) => event.sessionId,
        linking: ({ context, event }) =>
          context.intentId === event.id && context.linkSessionId === event.sessionId ? context.linking : null,
      }),
    },
  },
  states: {
    ready: {
      on: {
        RUN: { target: 'executing', actions: assign({ operation: ({ event }) => event.operation, completed: null }) },
      },
    },
    executing: {
      invoke: {
        src: 'execute',
        input: ({ context }) => context.operation!,
        onDone: {
          target: 'ready',
          actions: assign({
            completed: ({ context, event }) => ({
              id: context.operation!.id,
              ...(event.output.kind === IdentityAccessResultKind.LINKING
                ? { error: new AuthError(AuthErrorCode.LINK_PENDING, { operation: 'identityLinking' }) }
                : {}),
            }),
            linking: ({ event }) => ('transfer' in event.output ? event.output.transfer : null),
            intentId: ({ context, event }) => ('transfer' in event.output ? context.intentId : null),
            linkSessionId: ({ context, event }) => ('transfer' in event.output ? context.linkSessionId : null),
            operation: null,
          }),
        },
        onError: {
          target: 'ready',
          actions: assign({
            completed: ({ context, event }) => ({ id: context.operation!.id, error: event.error }),
            operation: null,
          }),
        },
      },
    },
  },
});
