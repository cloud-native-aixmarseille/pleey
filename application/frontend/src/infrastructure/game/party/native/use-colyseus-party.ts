import { useRoom, useRoomState } from '@colyseus/react';
import {
  PartyCommandKind,
  PartyConnectionIntent,
  PartyMediaStatus,
  type PartyRealtimeCommand,
} from '@pleey/domain/party';
import { useActorRef, useSelector } from '@xstate/react';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { fromPromise, waitFor } from 'xstate';
import {
  type PartyJourney,
  type PartyJourneyCommand,
  PartyJourneyStatus,
} from '../../../../application/game/party/shared/ports/party-journey';
import type { PartyCommandReconciliationPolicy } from '../../../../domains/game/party/services/party-command-reconciliation-policy';
import type {
  PartyConnectionPolicy,
  PartyEntryIntent,
  PreparedPartyConnection,
} from '../../../../domains/game/party/services/party-connection-policy';
import {
  PARTY_MANAGEMENT_ERROR_DEFINITIONS,
  PartyManagementErrorCode,
} from '../../../../domains/game/party/shared/errors/party-management-error-code';
import type { MediaAccessGrant } from '../../../../domains/media/ports/media-access.port';
import { createDomainError } from '../../../../domains/shared/errors/domain-error';
import type { ColyseusPartyClient, NativePartyRoom } from './colyseus-party-client';
import type { ColyseusPartyProjection } from './colyseus-party-projection';
import { createPartyCommandWorkflow } from './party-command-workflow';
import { createPartyConnectionWorkflow } from './party-connection-workflow';
import { partyErrorMessage } from './party-error-message';

export function useColyseusParty({
  client,
  projection,
  connectionPolicy,
  commandPolicy,
  identitySessionId,
  identityAvailable,
  identityChecked,
}: {
  readonly client: ColyseusPartyClient;
  readonly projection: ColyseusPartyProjection;
  readonly connectionPolicy: PartyConnectionPolicy;
  readonly commandPolicy: PartyCommandReconciliationPolicy;
  readonly identitySessionId: string | null;
  readonly identityAvailable: boolean;
  readonly identityChecked: boolean;
}): PartyJourney {
  const connectionWorkflow = useMemo(() => createPartyConnectionWorkflow(connectionPolicy), [connectionPolicy]);
  const commandWorkflow = useMemo(() => createPartyCommandWorkflow(commandPolicy), [commandPolicy]);
  const connectionActor = useActorRef(
    connectionWorkflow.provide({
      actors: {
        prepare: fromPromise<PreparedPartyConnection, PartyEntryIntent>(({ input, signal }) =>
          client.prepare(input, signal),
        ),
      },
    }),
  );
  const commandActor = useActorRef(commandWorkflow);
  const connection = useSelector(connectionActor, (state) => state);
  const command = useSelector(commandActor, (state) => state);
  const [notice, setNotice] = useState<PartyJourney['notice']>(null);
  const [lastTimedPlay, setLastTimedPlay] = useState(false);
  const previousIdentity = useRef(identitySessionId);
  // Only transient UI transition feedback; native snapshots remain the sole game-state source.
  const previousDisplay = useRef<{ partyId: string; phase: string; position: number; roundId: string } | null>(null);
  const attachment = connection.context.attachment;
  const canAttach = attachment !== null && !connectionPolicy.retryAttachment(connection.context.error);
  const { room, error } = useRoom(canAttach ? () => client.connect(attachment!) : null, [
    attachment?.request.commandId,
    canAttach,
  ]);
  const native = useRoomState(room);
  const currentRoom = useRef<NativePartyRoom | undefined>(undefined);
  currentRoom.current = room;
  const nativeConnection = room ? native?.connections?.[room.sessionId] : undefined;
  const currentIdentity = Boolean(identityAvailable && attachment?.identitySessionId === identitySessionId);
  const ready = currentIdentity && connection.matches(PartyJourneyStatus.OBSERVING);
  // Retain the last known safety constraint across socket/seat loss. A missing projection is not a safe pause.
  const timedPlay = connectionPolicy.isTimedPlay(
    currentIdentity && native?.common ? native.common : null,
    lastTimedPlay,
  );
  useEffect(() => {
    if (currentIdentity && native?.common) setLastTimedPlay(timedPlay);
  }, [currentIdentity, native?.common, timedPlay]);
  // Calibrate display deadlines once for each native server timestamp. Ordinary renders do not extend a timer.
  const clockOffsetMs = useMemo(
    () => (native?.common ? Date.now() - native.common.serverTimeMs : 0),
    [native?.common?.serverTimeMs, room],
  );
  let party: PartyJourney['party'] = null;
  let projectionFailed = false;
  try {
    party = currentIdentity ? projection.read(native, room?.sessionId, clockOffsetMs, ready) : null;
  } catch {
    projectionFailed = true;
  }

  useEffect(() => {
    const common = native?.common;
    if (!currentIdentity || !common) {
      previousDisplay.current = null;
      setNotice(null);
      return;
    }
    const previous = previousDisplay.current;
    const next = {
      partyId: common.partyId,
      phase: common.phase,
      position: common.stagePosition,
      roundId: common.roundExecutionId,
    };
    previousDisplay.current = next;
    const kind = connectionPolicy.progressNotice(previous, next);
    if (kind) setNotice({ id: `${common.partyId}:${common.revision}`, kind });
  }, [
    currentIdentity,
    connectionPolicy,
    native?.common?.partyId,
    native?.common?.phase,
    native?.common?.roundExecutionId,
    native?.common?.stagePosition,
  ]);

  const retryPending = useEffectEvent(() => {
    const active = currentRoom.current;
    if (active && commandActor.getSnapshot().matches('uncertain'))
      commandActor.send({ type: 'RETRY', execute: (value) => client.execute(active, value) });
  });
  const reportReady = useEffectEvent(() => {
    const active = currentRoom.current;
    const operationId = native?.common?.handoverOperationId;
    if (active && currentIdentity && operationId && nativeConnection?.canControl)
      void client.ready(active, operationId, nativeConnection.controllerGeneration).catch(() => {
        // A missing acknowledgement cannot extend the server's finite reattachment window.
      });
  });
  useEffect(() => {
    reportReady();
  }, [room, native?.common?.handoverOperationId, nativeConnection?.canControl, nativeConnection?.controllerGeneration]);
  useEffect(() => {
    if (!room) return;
    connectionActor.send({ type: 'CONNECTED' });
    retryPending();
    const dropped = () => {
      if (currentRoom.current === room) connectionActor.send({ type: 'DROP' });
    };
    const restored = () => {
      if (currentRoom.current === room) {
        connectionActor.send({ type: 'CONNECTED' });
        retryPending();
        reportReady();
      }
    };
    const lost = () => {
      if (currentRoom.current === room) connectionActor.send({ type: 'SEAT_LOST' });
    };
    room.onDrop(dropped);
    room.onReconnect(restored);
    room.onLeave(lost);
    return () => {
      room.onDrop.remove(dropped);
      room.onReconnect.remove(restored);
      room.onLeave.remove(lost);
    };
  }, [room, connectionActor]);
  useEffect(() => {
    if (error) connectionActor.send({ type: 'FAILED', error });
  }, [error, connectionActor]);
  useEffect(() => {
    if (!identityChecked) return;
    const changed = previousIdentity.current !== null && previousIdentity.current !== identitySessionId;
    previousIdentity.current = identitySessionId;
    if (changed || (attachment && attachment.identitySessionId !== identitySessionId)) {
      connectionActor.send({ type: 'CLOSE' });
      commandActor.send({ type: 'RESET' });
      setLastTimedPlay(false);
    }
  }, [identityChecked, identitySessionId, attachment, connectionActor, commandActor]);
  const personal = nativeConnection ? native?.personal?.[nativeConnection.participantId] : undefined;
  useEffect(() => {
    if (currentIdentity && personal?.selectedActionId)
      commandActor.send({
        type: 'OBSERVED',
        roundExecutionId: personal.roundExecutionId,
        selectedActionId: personal.selectedActionId,
      });
  }, [currentIdentity, personal?.roundExecutionId, personal?.selectedActionId, commandActor, command.value]);

  async function send(input: PartyJourneyCommand): Promise<void> {
    if (
      !ready ||
      !party ||
      !room ||
      !nativeConnection ||
      !commandPolicy.canSubmit(input.kind, nativeConnection.canControl)
    ) {
      throw createDomainError(
        PARTY_MANAGEMENT_ERROR_DEFINITIONS[PartyManagementErrorCode.PARTY_COMMAND_NOT_AVAILABLE],
        {
          operation: 'sendPartyCommand',
          reason: 'notReady',
        },
      );
    }
    const operation: PartyRealtimeCommand = { ...input, commandId: crypto.randomUUID() };
    const event = {
      type: 'SUBMIT' as const,
      execution: { command: operation, execute: (value: PartyRealtimeCommand) => client.execute(room, value) },
    };
    if (!commandActor.getSnapshot().can(event))
      throw createDomainError(
        PARTY_MANAGEMENT_ERROR_DEFINITIONS[PartyManagementErrorCode.PARTY_COMMAND_NOT_AVAILABLE],
        {
          operation: 'sendPartyCommand',
          reason: 'pendingCommand',
        },
      );
    commandActor.send(event);
    const settled = await waitFor(
      commandActor,
      (state) =>
        state.context.completed?.commandId === operation.commandId ||
        state.matches('uncertain') ||
        state.context.execution?.command.commandId !== operation.commandId,
    );
    if (settled.matches('uncertain'))
      throw createDomainError(PARTY_MANAGEMENT_ERROR_DEFINITIONS[PartyManagementErrorCode.CONNECTION_LOST], {
        operation: 'sendPartyCommand',
        reason: 'uncertain',
      });
    if (!settled.context.completed)
      throw createDomainError(
        PARTY_MANAGEMENT_ERROR_DEFINITIONS[PartyManagementErrorCode.PARTY_COMMAND_NOT_AVAILABLE],
        {
          operation: 'sendPartyCommand',
          reason: 'superseded',
        },
      );
    if (settled.context.completed.error) throw settled.context.completed.error;
    if (operation.kind === PartyCommandKind.LEAVE) connectionActor.send({ type: 'CLOSE' });
  }

  return {
    party,
    notice,
    consumeNotice: (id) => setNotice((current) => (current?.id === id ? null : current)),
    status: connection.value as PartyJourney['status'],
    canReload: commandPolicy.canReload(command.context.execution !== null, timedPlay),
    errorMessage: projectionFailed
      ? PartyManagementErrorCode.OBSERVE_FAILED
      : partyErrorMessage(connection.context.error),
    commandErrorMessage: partyErrorMessage(command.context.error),
    pendingCommand: command.context.execution?.command ?? null,
    uncertain: command.matches('uncertain'),
    controllerGeneration: nativeConnection?.controllerGeneration ?? 0,
    join: (input) => {
      commandActor.send({ type: 'RESET' });
      connectionActor.send({ type: 'ENTER', intent: { kind: PartyConnectionIntent.JOIN, ...input } });
    },
    open: (partyId) => {
      const current = connectionActor.getSnapshot().context;
      if (
        current.attachment?.request.partyId === partyId ||
        (current.intent?.kind === PartyConnectionIntent.REATTACH && current.intent.partyId === partyId)
      )
        return;
      if (commandActor.getSnapshot().context.execution) return;
      commandActor.send({ type: 'RESET' });
      connectionActor.send({ type: 'ENTER', intent: { kind: PartyConnectionIntent.REATTACH, partyId } });
    },
    retryConnection: () => connectionActor.send({ type: 'RETRY' }),
    retryCommand: () => {
      if (currentIdentity && room)
        commandActor.send({ type: 'RETRY', execute: (value) => client.execute(room, value) });
    },
    send,
    close: () => {
      // Home/navigation never discards an uncertain accepted command.
      if (commandActor.getSnapshot().context.execution) return;
      connectionActor.send({ type: 'CLOSE' });
      commandActor.send({ type: 'RESET' });
    },
    renewMedia: async (request) => {
      if (
        !room ||
        !ready ||
        !native?.common ||
        request.partyId !== native.common.partyId ||
        request.id !== native.common.mediaId
      ) {
        throw createDomainError(
          PARTY_MANAGEMENT_ERROR_DEFINITIONS[PartyManagementErrorCode.PARTY_COMMAND_NOT_AVAILABLE],
          { operation: 'renewPartyMedia', reason: 'notReady' },
        );
      }
      const previousExpiry = native.common.mediaExpiresAtMs;
      await room.request('refresh-media', { roundExecutionId: native.common.roundExecutionId });
      return new Promise<MediaAccessGrant>((resolve, reject) => {
        const stop = () => {
          clearTimeout(timeout);
          room.onStateChange.remove(updated);
          room.onLeave.remove(unavailable);
          room.onDrop.remove(unavailable);
        };
        const unavailable = () => {
          stop();
          reject(createDomainError(PARTY_MANAGEMENT_ERROR_DEFINITIONS[PartyManagementErrorCode.CONNECTION_LOST]));
        };
        const updated = () => {
          const common = room.state.common;
          if (
            !common ||
            currentRoom.current !== room ||
            common.partyId !== request.partyId ||
            common.mediaId !== request.id
          )
            return unavailable();
          if (common.mediaStatus === PartyMediaStatus.AVAILABLE && common.mediaExpiresAtMs > previousExpiry) {
            stop();
            resolve({
              id: request.id,
              partyId: request.partyId,
              uri: common.mediaUri,
              mimeType: common.mediaType,
              expiresAt: new Date(common.mediaExpiresAtMs).toISOString(),
            });
          }
        };
        const timeout = setTimeout(unavailable, 10_000);
        room.onStateChange(updated);
        room.onLeave(unavailable);
        room.onDrop(unavailable);
        updated();
      });
    },
  };
}
