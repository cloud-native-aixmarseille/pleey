import { PartyConnectionIntent, type PartyConnectionRequest } from '@pleey/domain/party';
import { assign, fromPromise, setup } from 'xstate';
import { PartyJourneyStatus } from '../../../../application/game/party/shared/ports/party-journey';
import { AuthError } from '../../../../domains/identity/errors/auth-error';
import { AuthErrorCode } from '../../../../domains/identity/errors/auth-error-code';
import { ClientUpdateRequiredError } from '../../../../domains/shared/errors/client-update-required-error';

export type PartyEntryIntent =
  | {
      readonly kind: PartyConnectionIntent.JOIN;
      readonly pin: string;
      readonly displayName: string;
      readonly avatarSeed: string;
      readonly password?: string;
    }
  | { readonly kind: PartyConnectionIntent.REATTACH; readonly partyId: string };
export interface PreparedPartyConnection {
  readonly identitySessionId: string;
  readonly request: PartyConnectionRequest;
}
interface ConnectionContext {
  readonly intent: PartyEntryIntent | null;
  readonly attachment: PreparedPartyConnection | null;
  readonly error: unknown;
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
export const partyConnectionWorkflow = setup({
  types: { context: {} as ConnectionContext, events: {} as ConnectionEvent },
  actors: {
    prepare: fromPromise<PreparedPartyConnection, PartyEntryIntent>(async () => {
      throw new AuthError(AuthErrorCode.SESSION_UNAVAILABLE, { operation: 'prepareParty' });
    }),
  },
}).createMachine({
  id: 'party-connection',
  initial: PartyJourneyStatus.IDLE,
  context: { intent: null, attachment: null, error: null },
  on: {
    ENTER: {
      target: `.${PartyJourneyStatus.PREPARING}`,
      reenter: true,
      actions: assign({ intent: ({ event }) => event.intent, attachment: null, error: null }),
    },
    CLOSE: { target: `.${PartyJourneyStatus.IDLE}`, actions: assign({ intent: null, attachment: null, error: null }) },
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
            intent: ({ event }) => ({ kind: PartyConnectionIntent.REATTACH, partyId: event.output.request.partyId }),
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
            attachment: ({ context }) => {
              const { password: _password, ...request } = context.attachment!.request;
              return { ...context.attachment!, request };
            },
          }),
        },
        FAILED: [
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
