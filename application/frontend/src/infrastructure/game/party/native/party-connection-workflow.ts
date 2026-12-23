import { assign, fromPromise, setup } from 'xstate';
import { PartyJourneyStatus } from '../../../../application/game/party/shared/ports/party-journey';
import {
  PartyConnectionPolicy,
  type PartyEntryIntent,
  type PreparedPartyConnection,
} from '../../../../domains/game/party/services/party-connection-policy';
import { AuthError } from '../../../../domains/identity/errors/auth-error';
import { AuthErrorCode } from '../../../../domains/identity/errors/auth-error-code';
import { ClientUpdateRequiredError } from '../../../../domains/shared/errors/client-update-required-error';

interface ConnectionContext {
  readonly intent: PartyEntryIntent | null;
  readonly attachment: PreparedPartyConnection | null;
  readonly error: unknown;
  readonly retryAttempt: number;
}
type ConnectionEvent =
  | { type: 'ENTER'; intent: PartyEntryIntent }
  | { type: 'CONNECTED' }
  | { type: 'DROP' }
  | { type: 'SEAT_LOST' }
  | { type: 'FAILED'; error: unknown }
  | { type: 'RETRY' }
  | { type: 'CLOSE' };

/** Native Colyseus owns connection attempts and reconnect backoff. This actor owns durable reattachment intent. */
export function createPartyConnectionWorkflow(policy: PartyConnectionPolicy) {
  return setup({
    types: { context: {} as ConnectionContext, events: {} as ConnectionEvent },
    actors: {
      prepare: fromPromise<PreparedPartyConnection, PartyEntryIntent>(async () => {
        throw new AuthError(AuthErrorCode.SESSION_UNAVAILABLE, { operation: 'prepareParty' });
      }),
    },
    delays: {
      retryAttachment: ({ context }) => policy.retryDelay(context.retryAttempt),
    },
  }).createMachine({
    id: 'party-connection',
    initial: PartyJourneyStatus.IDLE,
    context: { intent: null, attachment: null, error: null, retryAttempt: 0 },
    on: {
      ENTER: {
        target: `.${PartyJourneyStatus.PREPARING}`,
        reenter: true,
        actions: assign({ intent: ({ event }) => event.intent, attachment: null, error: null, retryAttempt: 0 }),
      },
      CLOSE: {
        target: `.${PartyJourneyStatus.IDLE}`,
        actions: assign({ intent: null, attachment: null, error: null, retryAttempt: 0 }),
      },
    },
    states: {
      [PartyJourneyStatus.IDLE]: {},
      [PartyJourneyStatus.PREPARING]: {
        invoke: {
          src: 'prepare',
          input: ({ context }) => context.intent!,
          onDone: {
            target: PartyJourneyStatus.ATTACHING,
            actions: assign({
              attachment: ({ event }) => event.output,
              // A new connection after this attempt always uses current-cookie membership, never the party password.
              intent: ({ event }) => policy.reconnect(event.output),
            }),
          },
          onError: { target: PartyJourneyStatus.UNAVAILABLE, actions: assign({ error: ({ event }) => event.error }) },
        },
      },
      [PartyJourneyStatus.ATTACHING]: {
        on: {
          CONNECTED: {
            target: PartyJourneyStatus.OBSERVING,
            actions: assign({
              attachment: ({ context }) => policy.connected(context.attachment!),
              retryAttempt: 0,
              error: null,
            }),
          },
          FAILED: [
            {
              guard: ({ event }) => policy.retryAttachment(event.error),
              target: PartyJourneyStatus.RECONNECTING,
              actions: assign({ error: ({ event }) => event.error }),
            },
            {
              guard: ({ event }) => event.error instanceof ClientUpdateRequiredError,
              target: PartyJourneyStatus.UPDATE_REQUIRED,
              actions: assign({ error: ({ event }) => event.error, attachment: null }),
            },
            {
              target: PartyJourneyStatus.UNAVAILABLE,
              actions: assign({ error: ({ event }) => event.error, attachment: null }),
            },
          ],
        },
      },
      [PartyJourneyStatus.OBSERVING]: {
        on: {
          DROP: PartyJourneyStatus.RECONNECTING,
          SEAT_LOST: { target: PartyJourneyStatus.PREPARING, actions: assign({ attachment: null }) },
        },
      },
      [PartyJourneyStatus.RECONNECTING]: {
        after: {
          retryAttachment: {
            guard: ({ context }) => policy.retryAttachment(context.error),
            target: PartyJourneyStatus.ATTACHING,
            actions: assign({ error: null, retryAttempt: ({ context }) => context.retryAttempt + 1 }),
          },
        },
        on: {
          CONNECTED: PartyJourneyStatus.OBSERVING,
          SEAT_LOST: { target: PartyJourneyStatus.PREPARING, actions: assign({ attachment: null }) },
        },
      },
      [PartyJourneyStatus.UPDATE_REQUIRED]: {},
      [PartyJourneyStatus.UNAVAILABLE]: {
        on: {
          RETRY: {
            target: PartyJourneyStatus.PREPARING,
            guard: ({ context }) => context.intent !== null,
            actions: assign({ error: null }),
          },
        },
      },
    },
  });
}
