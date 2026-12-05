import { Encoder, schema, t } from '@colyseus/schema';
import { Room } from '@colyseus/sdk';
import {
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  type PartyId,
  PartyRoundState,
  PartyRuntimePhase,
  PartyStatus,
} from '@pleey/domain/party';
import { act, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PartyJourneyStatus } from '../../../../application/game/party/shared/ports/party-journey';
import { PartyCommandReconciliationPolicy } from '../../../../domains/game/party/services/party-command-reconciliation-policy';
import type {
  PartyEntryIntent,
  PreparedPartyConnection,
} from '../../../../domains/game/party/services/party-connection-policy';
import { PartyConnectionPolicy } from '../../../../domains/game/party/services/party-connection-policy';
import { ClientUpdateRequiredError } from '../../../../domains/shared/errors/client-update-required-error';
import { PartyFixtureFactory } from '../../../../test-utils/fixtures/party-fixture-factory';
import type { ColyseusPartyClient, NativePartyRoom } from './colyseus-party-client';
import type { ColyseusPartyProjection } from './colyseus-party-projection';
import { useColyseusParty } from './use-colyseus-party';

// Native decoding and hooks are real. Only network/application adapters are replaced.
const Common = schema(
  {
    partyId: t.string(),
    status: t.string(),
    roundState: t.string(),
    phase: t.string(),
    stagePosition: t.number(),
    roundExecutionId: t.string(),
    revision: t.number(),
    serverTimeMs: t.number(),
  },
  'ClientLifecycleCommon',
);
const Connection = schema(
  { participantId: t.string(), canControl: t.boolean(), controllerGeneration: t.number() },
  'ClientLifecycleConnection',
);
const State = schema({ common: t.ref(Common), connections: t.map(Connection) }, 'ClientLifecycleState');

function nativeRoom(partyId: string) {
  const room = new Room('party', State);
  room.sessionId = crypto.randomUUID();
  const state = new State();
  Object.assign(state.common, { partyId, status: PartyStatus.WAITING, roundState: '', phase: PartyRuntimePhase.LOBBY });
  const connection = new Connection();
  Object.assign(connection, { participantId: crypto.randomUUID(), canControl: true, controllerGeneration: 1 });
  state.connections.set(room.sessionId, connection);
  const encoder = new Encoder(state);
  room.serializer.setState(encoder.encodeAll());
  encoder.discardChanges();
  const leave = vi.spyOn(room, 'leave');
  return {
    room,
    leave,
    native: room as unknown as NativePartyRoom,
    play(status: string, roundState: string) {
      Object.assign(state.common, { status, roundState, phase: PartyRuntimePhase.STAGE });
      room.serializer.patch(encoder.encode());
      encoder.discardChanges();
      room.onStateChange.invoke(room.state);
    },
  };
}

function clientFixture() {
  const prepare = vi.fn(
    async (intent: PartyEntryIntent): Promise<PreparedPartyConnection> => ({
      identitySessionId: 'native-session',
      request: {
        partyId: intent.kind === PartyConnectionIntent.REATTACH ? intent.partyId : crypto.randomUUID(),
        intent: PartyConnectionIntent.REATTACH,
        commandId: crypto.randomUUID(),
        protocolVersion: PARTY_PROTOCOL_VERSION,
      },
    }),
  );
  const connect = vi.fn<ColyseusPartyClient['connect']>();
  const execute = vi.fn<ColyseusPartyClient['execute']>().mockResolvedValue({});
  const projection = {
    read: vi.fn<ColyseusPartyProjection['read']>((state, sessionId, _offset, ready) =>
      state?.common?.partyId && sessionId
        ? new PartyFixtureFactory().createPartyObservation({
            partyId: state.common.partyId as PartyId,
            canControl: ready,
          })
        : null,
    ),
  };
  return {
    prepare,
    connect,
    execute,
    properties: {
      connectionPolicy: new PartyConnectionPolicy(),
      commandPolicy: new PartyCommandReconciliationPolicy(),
      client: { prepare, connect, execute } as unknown as ColyseusPartyClient,
      projection: projection as unknown as ColyseusPartyProjection,
      identitySessionId: 'native-session',
      identityAvailable: true,
      identityChecked: true,
    },
  };
}

describe('Native party lifecycle integration', () => {
  it('keeps the timed-play constraint when seat loss discovers an incompatible server', async () => {
    // Arrange + Act + Assert
    const fixture = clientFixture();
    const partyId = crypto.randomUUID() as PartyId;
    const native = nativeRoom(partyId);
    fixture.connect
      .mockResolvedValueOnce(native.native)
      .mockRejectedValueOnce(new ClientUpdateRequiredError({ operation: 'attachParty' }));
    const { result, unmount, rerender } = renderHook((properties) => useColyseusParty(properties), {
      wrapper: StrictMode,
      initialProps: fixture.properties,
    });
    try {
      act(() => result.current.open(partyId));
      await waitFor(() => expect(result.current.status).toBe(PartyJourneyStatus.OBSERVING));
      expect(fixture.connect).toHaveBeenCalledOnce();
      expect(result.current.canReload).toBe(true);
      act(() => native.play(PartyStatus.ACTIVE, PartyRoundState.OPEN));
      expect(result.current.canReload).toBe(false);
      await act(async () => {
        await native.room.leave();
      });
      await waitFor(() => expect(result.current.status).toBe(PartyJourneyStatus.UPDATE_REQUIRED));
      expect(result.current.party).toBeNull();
      expect(result.current.canReload).toBe(false);
      act(() => result.current.open(partyId));
      expect(result.current.status).toBe(PartyJourneyStatus.UPDATE_REQUIRED);
      expect(fixture.connect).toHaveBeenCalledTimes(2);
      // Confirmed identity replacement also clears state when the failed attachment is already gone.
      rerender({ ...fixture.properties, identitySessionId: 'replacement-session' });
      await waitFor(() => expect(result.current.status).toBe(PartyJourneyStatus.IDLE));
      expect(result.current.canReload).toBe(true);
      expect(result.current.pendingCommand).toBeNull();
    } finally {
      unmount();
      await native.room.leave();
    }
  });

  it('retains an uncertain command across Home navigation until its native receipt is reconciled', async () => {
    // Arrange + Act + Assert
    const fixture = clientFixture();
    const partyId = crypto.randomUUID() as PartyId;
    const native = nativeRoom(partyId);
    fixture.connect.mockResolvedValue(native.native);
    fixture.execute.mockRejectedValueOnce(new Error('Connection lost after submission')).mockResolvedValueOnce({});
    const { result, unmount } = renderHook(() => useColyseusParty(fixture.properties));
    try {
      act(() => result.current.open(partyId));
      await waitFor(() => expect(result.current.status).toBe(PartyJourneyStatus.OBSERVING));
      await act(async () => {
        await expect(result.current.send({ kind: PartyCommandKind.CONTROL, expectedGeneration: 1 })).rejects.toThrow();
      });
      const pending = result.current.pendingCommand;
      act(() => result.current.close());
      expect(result.current.pendingCommand).toEqual(pending);
      expect(result.current.canReload).toBe(false);
      expect(native.leave).not.toHaveBeenCalled();
      act(() => result.current.retryCommand());
      await waitFor(() => expect(result.current.pendingCommand).toBeNull());
      expect(fixture.execute.mock.calls[1][1]).toEqual(fixture.execute.mock.calls[0][1]);
      expect(result.current.canReload).toBe(true);
    } finally {
      unmount();
      await native.room.leave();
    }
  });

  it('disposes a late obsolete join and ignores old-room events after selecting another party', async () => {
    // Arrange + Act + Assert
    const fixture = clientFixture();
    const old = nativeRoom(crypto.randomUUID());
    const current = nativeRoom(crypto.randomUUID());
    let resolveOld!: (room: NativePartyRoom) => void;
    const delayed = new Promise<NativePartyRoom>((resolve) => {
      resolveOld = resolve;
    });
    fixture.connect.mockReturnValueOnce(delayed).mockResolvedValueOnce(current.native);
    const { result, unmount } = renderHook(() => useColyseusParty(fixture.properties), { wrapper: StrictMode });
    try {
      act(() => result.current.open(old.room.state.common.partyId as PartyId));
      await waitFor(() => expect(fixture.connect).toHaveBeenCalledOnce());
      act(() => result.current.open(current.room.state.common.partyId as PartyId));
      await waitFor(() => expect(result.current.status).toBe(PartyJourneyStatus.OBSERVING));
      await act(async () => {
        resolveOld(old.native);
        await delayed;
      });
      await waitFor(() => expect(old.leave).toHaveBeenCalledOnce());
      expect(result.current.party?.partyId).toBe(current.room.state.common.partyId);
      act(() => old.room.onDrop.invoke(1006));
      expect(result.current.status).toBe(PartyJourneyStatus.OBSERVING);
      expect(fixture.execute).not.toHaveBeenCalled();
    } finally {
      unmount();
      await old.room.leave();
      await current.room.leave();
    }
  });
});
