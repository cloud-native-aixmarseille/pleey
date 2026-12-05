import { assign, fromPromise, setup } from 'xstate';
import type { IdentityLinking } from '../../domains/identity/entities/identity-linking';
import {
  IdentityLinkingPolicy,
  type IdentityWorkflowResult,
} from '../../domains/identity/services/identity-linking-policy';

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
export function createIdentityWorkflow(policy: IdentityLinkingPolicy) {
  return setup({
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
          linking: ({ context, event }) => policy.preserveLink(context, event.id, event.sessionId),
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
            actions: assign(({ context, event }) => policy.completion(context.operation!.id, event.output, context)),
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
}
