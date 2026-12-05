import { GameErrorCode } from '@pleey/domain/errors';
import { PartyCommandKind, type PartyRealtimeCommand } from '@pleey/domain/party';
import { assign, fromPromise, setup } from 'xstate';

interface CommandExecution {
  readonly command: PartyRealtimeCommand;
  readonly execute: (command: PartyRealtimeCommand) => Promise<unknown>;
}
interface CommandContext {
  readonly execution: CommandExecution | null;
  readonly error: unknown;
  readonly wasUncertain: boolean;
  readonly completed: { readonly commandId: string; readonly error?: unknown } | null;
}
type CommandEvent =
  | { type: 'SUBMIT'; execution: CommandExecution }
  | { type: 'RETRY'; execute: CommandExecution['execute'] }
  | { type: 'OBSERVED'; roundExecutionId: string; selectedActionId: string }
  | { type: 'RESET' };

function isCertainPartyRejection(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.name === 'rejected' &&
    'reason' in error &&
    !!error.reason &&
    typeof error.reason === 'object' &&
    'code' in error.reason &&
    error.reason.code !== GameErrorCode.UNKNOWN_ERROR
  );
}

/** Retains only an unresolved command in memory; no gameplay copy, offline queue or retry timer. */
export const partyCommandWorkflow = setup({
  types: { context: {} as CommandContext, events: {} as CommandEvent },
  actors: { send: fromPromise<unknown, CommandExecution>(({ input }) => input.execute(input.command)) },
}).createMachine({
  id: 'party-command',
  initial: 'idle',
  context: { execution: null, error: null, completed: null, wasUncertain: false },
  on: {
    RESET: { target: '.idle', actions: assign({ execution: null, error: null, completed: null, wasUncertain: false }) },
  },
  states: {
    idle: {
      on: {
        SUBMIT: {
          target: 'sending',
          actions: assign({
            execution: ({ event }) => event.execution,
            completed: null,
            error: null,
            wasUncertain: false,
          }),
        },
      },
    },
    sending: {
      invoke: {
        src: 'send',
        input: ({ context }) => context.execution!,
        onDone: {
          target: 'idle',
          actions: assign({
            completed: ({ context }) => ({ commandId: context.execution!.command.commandId }),
            execution: null,
            error: null,
          }),
        },
        onError: [
          {
            target: 'idle',
            guard: ({ context, event }) => !context.wasUncertain && isCertainPartyRejection(event.error),
            actions: assign({
              completed: ({ context, event }) => ({
                commandId: context.execution!.command.commandId,
                error: event.error,
              }),
              execution: null,
              error: ({ event }) => event.error,
            }),
          },
          { target: 'uncertain', actions: assign({ wasUncertain: true, error: ({ event }) => event.error }) },
        ],
      },
    },
    uncertain: {
      on: {
        RETRY: {
          target: 'sending',
          actions: assign({ execution: ({ context, event }) => ({ ...context.execution!, execute: event.execute }) }),
        },
        OBSERVED: {
          target: 'idle',
          guard: ({ context, event }) =>
            context.execution?.command.kind === PartyCommandKind.ANSWER &&
            context.execution.command.roundExecutionId === event.roundExecutionId &&
            context.execution.command.selectedActionId === event.selectedActionId,
          actions: assign({
            completed: ({ context }) => ({ commandId: context.execution!.command.commandId }),
            execution: null,
            error: null,
          }),
        },
      },
    },
  },
});
