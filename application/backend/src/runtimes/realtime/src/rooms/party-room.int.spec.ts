import assert from 'node:assert/strict';
import { matchMaker, Protocol } from '@colyseus/core';
import { DatabaseMediaAssetStatus, mediaAssets, questions, requestLimits } from '@pleey/backend-database/schema';
import { GameErrorCode } from '@pleey/domain/errors';
import {
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  PartyHostAction,
  PartyMediaStatus,
  PartyRole,
  PartyRoundState,
  PartyRuntimePhase,
} from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import type { PartyRoomState } from '../state/party-room-state.js';
import {
  AuthoritativePartyFixture,
  waitForPartyState,
} from '../test-utils/fixtures/integration/authoritative-party.fixture.js';

describe('PartyRoom', () => {
  it('joins the single authoritative room while background activation is still reconstructing it', async () => {
    // Arrange: hold reconstruction so the real HTTP matchmaking request overlaps background creation.
    const fixture = new AuthoritativePartyFixture();
    const release = Promise.withResolvers<void>();
    let connection: Promise<typeof fixture.host> | undefined;
    let activation: Promise<unknown> | undefined;
    // Arrange + Act + Assert: release the reconstruction barrier and close native resources even on failure.
    try {
      await fixture.open(process.env.PLEEY_TEST_DATABASE_URL);
      const party = await fixture.database.party(await fixture.database.user('registered'), false);
      const recovery = fixture.dependencies.recovery.execute.bind(fixture.dependencies.recovery);
      vi.spyOn(fixture.dependencies.recovery, 'execute').mockImplementation(async (authority) => {
        if (authority.partyId === party.party.id) await release.promise;
        return recovery(authority);
      });
      const activations = vi.spyOn(fixture.dependencies.activation, 'activate');
      activation = fixture.dependencies.activation.activate(party.party.id);
      connection = fixture.client(party.host.headers).joinOrCreate<PartyRoomState>('party', {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId: party.party.id,
        intent: PartyConnectionIntent.REATTACH,
        commandId: uuidv7(),
      });
      // Attach rejection handling immediately, including when deliberately testing the regression.
      void connection.catch(() => {});
      // Act: finish only after both native entry paths have reached the activation boundary.
      await vi.waitFor(() => expect(activations).toHaveBeenCalledTimes(2));
      release.resolve();
      await activation;
      const room = await connection;
      await waitForPartyState(room, (state) => state.common?.partyId === party.party.id);
      // Assert: an admitted host observes the one room, with no transient ownership failure.
      const listings = await matchMaker.query({ name: 'party', partyId: party.party.id });
      expect(listings).toHaveLength(1);
      expect(listings[0].roomId).toBe(room.roomId);
      expect(room.state.connections.get(room.sessionId)?.role).toBe(PartyRole.HOST);
    } finally {
      release.resolve();
      await activation?.catch(() => {});
      const room = await connection?.catch(() => undefined);
      if (room?.connection.isOpen) await room.leave();
      vi.restoreAllMocks();
      await fixture.close();
    }
  });

  it('reveals completed voting without a host browser and replays its receipt after a rewind', async () => {
    // Arrange
    const fixture = new AuthoritativePartyFixture(null, false, {
      questionReadingTimeSeconds: 0,
      allowOptionChangeAfterVoting: false,
    });
    let returningHost: typeof fixture.host | undefined;
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await fixture.open(process.env.PLEEY_TEST_DATABASE_URL);
      const previousClient = await fixture.database.user(true);
      await expect(
        fixture.client(previousClient.headers).joinOrCreate<PartyRoomState>('party', {
          protocolVersion: PARTY_PROTOCOL_VERSION - 1,
          partyId: fixture.party.party.id,
          intent: PartyConnectionIntent.JOIN,
          commandId: uuidv7(),
          displayName: 'Previous client',
          avatarSeed: 'previous',
        }),
      ).rejects.toMatchObject({ code: 426, message: 'CLIENT_UPDATE_REQUIRED' });
      const first = await fixture.join((await fixture.database.user(true)).headers);
      const second = await fixture.join((await fixture.database.user(true)).headers);
      await fixture.host.request(PartyCommandKind.HOST, {
        commandId: uuidv7(),
        action: PartyHostAction.START,
        roundExecutionId: null,
      });
      await waitForPartyState(first, (state) => state.common.roundState === PartyRoundState.OPEN);
      await fixture.host.leave();
      const playerConnection = first.state.connections.get(first.sessionId);
      assert(playerConnection);
      const answer = {
        commandId: uuidv7(),
        roundExecutionId: first.state.common.roundExecutionId,
        selectedActionId: fixture.quiz.answers[0].id,
      };
      const patches: number[] = [];
      const receive = first.connection.events.onmessage;
      first.connection.events.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        const bytes = new Uint8Array(event.data);
        if (bytes[0] === Protocol.ROOM_STATE_PATCH) patches.push(bytes.byteLength);
        return receive?.(event);
      };
      // Act
      const receipt = await first.request(PartyCommandKind.ANSWER, answer);
      await waitForPartyState(
        first,
        (state) => state.personal.get(playerConnection.participantId)?.selectedActionId === answer.selectedActionId,
      );
      // One answer changes the revision and the player's selection, not the unchanged party/content snapshot.
      expect(patches.length).toBeGreaterThan(0);
      expect(patches.reduce((sum, bytes) => sum + bytes, 0)).toBeLessThan(512);
      expect(first.state.common.phase).toBe('stage');
      await second.request(PartyCommandKind.ANSWER, { ...answer, commandId: uuidv7() });
      await waitForPartyState(first, (state) => state.common.phase === PartyRuntimePhase.RESULT);
      // Assert
      expect(first.state.common.roundState).toBe(PartyRoundState.CLOSED);
      expect(first.state.common.participants.get(playerConnection.participantId)?.totalScore).toBeGreaterThan(0);
      returningHost = await fixture.client(fixture.party.host.headers).joinOrCreate<PartyRoomState>('party', {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId: fixture.party.party.id,
        intent: PartyConnectionIntent.REATTACH,
        commandId: uuidv7(),
      });
      await waitForPartyState(returningHost, (state) => Boolean(state.common?.partyId));
      const connection = returningHost.state.connections.get(returningHost.sessionId);
      assert(connection);
      expect(connection).toMatchObject({ role: PartyRole.HOST, canControl: false });
      await returningHost.request(PartyCommandKind.CONTROL, {
        commandId: uuidv7(),
        expectedGeneration: connection.controllerGeneration,
      });
      await returningHost.request(PartyCommandKind.HOST, {
        commandId: uuidv7(),
        action: PartyHostAction.REWIND_PARTY,
        roundExecutionId: answer.roundExecutionId,
      });
      await waitForPartyState(first, (state) => state.common.phase === PartyRuntimePhase.LOBBY);
      expect(await first.request(PartyCommandKind.ANSWER, answer)).toEqual(receipt);
      expect(fixture.failures).toBe(0);
    } finally {
      if (returningHost?.connection.isOpen) await returningHost.leave();
      await fixture.close();
    }
  });

  it('uses native requests, clocks and views without leaking options, answers or scoring across phases and controllers', async () => {
    const assetId = uuidv7();
    const issuer = {
      issue: vi.fn().mockResolvedValue({
        id: assetId,
        uri: 'https://media.example/signed?proof=test',
        mimeType: 'image/webp',
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      }),
    };
    const fixture = new AuthoritativePartyFixture(issuer, true, { allowOptionChangeAfterVoting: true });
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      await fixture.open(process.env.PLEEY_TEST_DATABASE_URL);
      await fixture.database.database.insert(mediaAssets).values({
        id: assetId,
        objectKey: 'quiz/media',
        uri: 'https://storage.example/private-object',
        mimeType: 'image/webp',
        byteSize: 1,
        status: DatabaseMediaAssetStatus.READY,
      });
      await fixture.database.database
        .update(questions)
        .set({ mediaAssetId: assetId })
        .where(eq(questions.id, fixture.quiz.question.id));
      const identity = await fixture.database.user(true);
      expect(fixture.host.state.host.passwordResetRequired).toBe(true);
      await expect(fixture.join(identity.headers)).rejects.toThrow(GameErrorCode.PARTY_PASSWORD_REQUIRED);
      const protection = { commandId: uuidv7(), password: 'new-private-party-password' };
      const passwordReceipt = await fixture.host.request(PartyCommandKind.PASSWORD, protection);
      expect(passwordReceipt).toMatchObject({ kind: PartyCommandKind.PASSWORD, commandId: protection.commandId });
      expect(passwordReceipt).not.toHaveProperty('fingerprint');
      expect(passwordReceipt).not.toHaveProperty('verifier');
      expect(await fixture.host.request(PartyCommandKind.PASSWORD, protection)).toEqual(passwordReceipt);
      await expect(
        fixture.host.request(PartyCommandKind.PASSWORD, { ...protection, password: 'different-password' }),
      ).rejects.toMatchObject({ reason: { code: GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE } });
      await waitForPartyState(fixture.host, (state) => state.host.passwordResetRequired === false);
      const player = await fixture.join(identity.headers, PartyConnectionIntent.JOIN, protection.password);
      const observer = await fixture.join(identity.headers, PartyConnectionIntent.REATTACH);
      expect(observer.sessionId).not.toBe(player.sessionId);
      const playerConnection = player.state.connections.get(player.sessionId);
      assert(playerConnection);
      const participantId = playerConnection.participantId;
      expect(player.state.connections.get(player.sessionId)?.canControl).toBe(true);
      expect(observer.state.connections.get(observer.sessionId)?.canControl).toBe(false);
      // Exhausting new-connection budgets must not throttle already admitted gameplay messages.
      await fixture.database.database.update(requestLimits).set({ points: 60 });
      await expect(fixture.join(identity.headers, PartyConnectionIntent.REATTACH)).rejects.toMatchObject({
        code: 429,
        message: 'RATE_LIMITED',
      });
      expect(issuer.issue).not.toHaveBeenCalled();
      await fixture.host.request(PartyCommandKind.HOST, {
        commandId: uuidv7(),
        action: PartyHostAction.START,
        roundExecutionId: null,
      });
      await waitForPartyState(player, (state) => state.common.roundState === PartyRoundState.READING);
      expect(player.state.common.mediaUri).toBe('https://media.example/signed?proof=test');
      expect(player.state.common.options.length).toBe(0);
      expect(player.state.common.revealedOptions.length).toBe(0);
      expect(player.state.personal.get(participantId)?.result).toBeUndefined();
      await waitForPartyState(fixture.host, (state) => state.common.roundState === PartyRoundState.READING);
      expect(fixture.host.state.common.options.length).toBe(0);
      await waitForPartyState(player, (state) => state.common.roundState === PartyRoundState.OPEN);
      const answer = {
        commandId: uuidv7(),
        roundExecutionId: player.state.common.roundExecutionId,
        selectedActionId: fixture.quiz.answers[0].id,
      };
      const receipt = await player.request(PartyCommandKind.ANSWER, answer);
      expect(receipt).toMatchObject({
        kind: PartyCommandKind.ANSWER,
        commandId: answer.commandId,
        selectedActionId: answer.selectedActionId,
      });
      expect(receipt).not.toHaveProperty('points');
      expect(await player.request(PartyCommandKind.ANSWER, answer)).toEqual(receipt);
      await waitForPartyState(
        player,
        (state) => state.personal.get(participantId)?.selectedActionId === answer.selectedActionId,
      );
      expect(player.state.personal.get(participantId)?.result).toBeUndefined();
      expect(player.state.common.participants.get(participantId)?.totalScore).toBe(0);
      await waitForPartyState(fixture.host, (state) => state.host?.submittedCount === 1);
      expect(fixture.host.state.personal.size).toBe(0);
      expect(fixture.host.state.common.revealedOptions.length).toBe(0);
      await expect(observer.request(PartyCommandKind.ANSWER, { ...answer, commandId: uuidv7() })).rejects.toMatchObject(
        {
          reason: { code: GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE },
        },
      );
      await observer.request(PartyCommandKind.CONTROL, { commandId: uuidv7(), expectedGeneration: 1 });
      await waitForPartyState(player, (state) => state.connections.get(player.sessionId)?.canControl === false);
      await waitForPartyState(observer, (state) => state.connections.get(observer.sessionId)?.canControl === true);
      await expect(player.request(PartyCommandKind.ANSWER, { ...answer, commandId: uuidv7() })).rejects.toMatchObject({
        reason: { code: GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE },
      });
      expect(await player.request(PartyCommandKind.ANSWER, answer)).toEqual(receipt);
      await fixture.host.request(PartyCommandKind.HOST, {
        commandId: uuidv7(),
        action: PartyHostAction.REVEAL,
        roundExecutionId: answer.roundExecutionId,
      });
      await waitForPartyState(observer, (state) => state.common.phase === PartyRuntimePhase.RESULT);
      expect(observer.state.common.revealedOptions[0]).toMatchObject({
        id: answer.selectedActionId,
        correct: true,
        count: 1,
      });
      expect(observer.state.personal.get(participantId)?.result?.points).toBeGreaterThan(0);
      expect(observer.state.common.participants.get(participantId)?.totalScore).toBeGreaterThan(0);
      await waitForPartyState(fixture.host, (state) => state.common.phase === PartyRuntimePhase.RESULT);
      expect(fixture.host.state.personal.size).toBe(0);
      issuer.issue.mockRejectedValueOnce(new Error('synthetic unavailable storage'));
      const refresh = await observer.request('refresh-media', { roundExecutionId: answer.roundExecutionId });
      expect(refresh).toEqual({ refreshed: true });
      await waitForPartyState(observer, (state) => state.common.mediaStatus === PartyMediaStatus.UNAVAILABLE);
      expect(observer.state.common.mediaUri).toBe('');
      expect(observer.state.common.phase).toBe('result');
      expect(fixture.unavailableMedia).toBe(1);
      expect(fixture.failures).toBe(0);
    } finally {
      await fixture.close();
    }
  }, 12_000);
});
