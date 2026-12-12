import { PARTY_PROTOCOL_VERSION, PartyConnectionIntent } from '@pleey/domain/party';
import { describe, expect, it, vi } from 'vitest';
import { createActor, fromPromise, SimulatedClock, waitFor } from 'xstate';
import { PartyJourneyStatus } from '../../../../application/game/party/shared/ports/party-journey';
import type {
  PartyEntryIntent,
  PreparedPartyConnection,
} from '../../../../domains/game/party/services/party-connection-policy';
import { PartyConnectionPolicy } from '../../../../domains/game/party/services/party-connection-policy';
import { PartyExecutionUnavailableError } from '../../../../domains/game/party/shared/errors/party-execution-unavailable-error';
import { ClientUpdateRequiredError } from '../../../../domains/shared/errors/client-update-required-error';
import { createPartyConnectionWorkflow } from './party-connection-workflow';

describe('Party attachment coordination', () => {
  it('retries unavailable execution with the same receipt and cancels retries when leaving', async () => {
    // Arrange
    const prepared: PreparedPartyConnection = {
      identitySessionId: 'native-session',
      request: {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId: crypto.randomUUID(),
        commandId: crypto.randomUUID(),
        intent: PartyConnectionIntent.REATTACH,
      },
    };
    const prepare = vi.fn().mockResolvedValue(prepared);
    const clock = new SimulatedClock();
    const actor = createActor(
      createPartyConnectionWorkflow(new PartyConnectionPolicy()).provide({
        actors: {
          prepare: fromPromise<PreparedPartyConnection, PartyEntryIntent>(({ input }) => prepare(input)),
        },
      }),
      { clock },
    ).start();
    // Act + Assert
    try {
      actor.send({
        type: 'ENTER',
        intent: { kind: PartyConnectionIntent.REATTACH, partyId: prepared.request.partyId },
      });
      await waitFor(actor, (state) => state.matches(PartyJourneyStatus.ATTACHING));

      actor.send({ type: 'FAILED', error: new PartyExecutionUnavailableError({ operation: 'attachParty' }) });
      expect(actor.getSnapshot().matches(PartyJourneyStatus.RECONNECTING)).toBe(true);
      clock.increment(250);
      expect(actor.getSnapshot().matches(PartyJourneyStatus.ATTACHING)).toBe(true);
      expect(actor.getSnapshot().context.attachment).toEqual(prepared);
      expect(prepare).toHaveBeenCalledTimes(1);
      actor.send({ type: 'FAILED', error: new PartyExecutionUnavailableError({ operation: 'attachParty' }) });
      actor.send({ type: 'CLOSE' });
      clock.increment(10000);
      expect(actor.getSnapshot().matches(PartyJourneyStatus.IDLE)).toBe(true);
      expect(actor.getSnapshot().context.attachment).toBeNull();
    } finally {
      actor.stop();
    }
  });

  it('leaves native reconnect alone and uses membership without the password after seat loss', async () => {
    // Arrange + Act + Assert
    const prepared: PreparedPartyConnection = {
      identitySessionId: 'native-session',
      request: {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId: crypto.randomUUID(),
        commandId: crypto.randomUUID(),
        intent: PartyConnectionIntent.JOIN,
        password: 'private-party-password',
      },
    };
    const prepare = vi.fn().mockResolvedValue(prepared);
    const actor = createActor(
      createPartyConnectionWorkflow(new PartyConnectionPolicy()).provide({
        actors: {
          prepare: fromPromise<PreparedPartyConnection, PartyEntryIntent>(({ input }) => prepare(input)),
        },
      }),
    ).start();
    try {
      actor.send({
        type: 'ENTER',
        intent: {
          kind: PartyConnectionIntent.JOIN,
          pin: 'ABC123',
          displayName: 'Player',
          avatarSeed: 'seed',
          password: prepared.request.password,
        },
      });
      await waitFor(actor, (state) => state.matches(PartyJourneyStatus.ATTACHING));
      actor.send({ type: 'CONNECTED' });
      expect(actor.getSnapshot().context.attachment?.request).not.toHaveProperty('password');
      actor.send({ type: 'DROP' });
      actor.send({ type: 'CONNECTED' });
      expect(prepare).toHaveBeenCalledTimes(1);
      actor.send({ type: 'SEAT_LOST' });
      await waitFor(actor, (state) => state.matches(PartyJourneyStatus.ATTACHING));
      expect(prepare.mock.calls[1]).toEqual([
        { kind: PartyConnectionIntent.REATTACH, partyId: prepared.request.partyId },
      ]);
      actor.send({ type: 'FAILED', error: new Error('Offline') });
      expect(actor.getSnapshot().matches(PartyJourneyStatus.UNAVAILABLE)).toBe(true);
      actor.send({ type: 'RETRY' });
      await waitFor(actor, (state) => state.matches(PartyJourneyStatus.ATTACHING));
      actor.send({ type: 'FAILED', error: new ClientUpdateRequiredError({ operation: 'attachParty' }) });
      expect(actor.getSnapshot().matches(PartyJourneyStatus.UPDATE_REQUIRED)).toBe(true);
      actor.send({ type: 'RETRY' });
      expect(actor.getSnapshot().matches(PartyJourneyStatus.UPDATE_REQUIRED)).toBe(true);
      expect(prepare).toHaveBeenCalledTimes(3);
    } finally {
      actor.stop();
    }
  });

  it('cannot attach an obsolete pending join after navigation to a different party', async () => {
    // Arrange + Act + Assert
    let settleOld!: (value: PreparedPartyConnection) => void;
    const old = new Promise<PreparedPartyConnection>((resolve) => {
      settleOld = resolve;
    });
    const fresh: PreparedPartyConnection = {
      identitySessionId: 'native-session',
      request: {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId: crypto.randomUUID(),
        commandId: crypto.randomUUID(),
        intent: PartyConnectionIntent.REATTACH,
      },
    };
    const prepare = vi.fn().mockReturnValueOnce(old).mockResolvedValueOnce(fresh);
    const actor = createActor(
      createPartyConnectionWorkflow(new PartyConnectionPolicy()).provide({
        actors: {
          prepare: fromPromise<PreparedPartyConnection, PartyEntryIntent>(({ input }) => prepare(input)),
        },
      }),
    ).start();
    try {
      actor.send({ type: 'ENTER', intent: { kind: PartyConnectionIntent.REATTACH, partyId: crypto.randomUUID() } });
      actor.send({ type: 'ENTER', intent: { kind: PartyConnectionIntent.REATTACH, partyId: fresh.request.partyId } });
      await waitFor(actor, (state) => state.matches(PartyJourneyStatus.ATTACHING));
      settleOld({ ...fresh, request: { ...fresh.request, partyId: crypto.randomUUID() } });
      await old;
      expect(actor.getSnapshot().context.attachment).toEqual(fresh);
      actor.send({ type: 'CLOSE' });
      expect(actor.getSnapshot().context.intent).toBeNull();
    } finally {
      actor.stop();
    }
  });
});
