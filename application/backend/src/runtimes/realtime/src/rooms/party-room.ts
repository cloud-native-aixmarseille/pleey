import { ClientState, type MessageContext, Room, type RoomException, ServerError } from '@colyseus/core';
import type { ExpiringParticipation, IdentityTransferAction } from '@pleey/backend-identity/application';
import {
  type PartyCommandActor,
  type PartyCommandLane,
  type PartyOwnershipHandle,
  type PartyProjection,
  type PartyPublicationGrant,
  type SubmitPartyAnswer,
} from '@pleey/backend-parties/application';
import type { PlayedPartyContent } from '@pleey/backend-parties/domain';
import { PartyTimerEvent } from '@pleey/backend-parties/domain';
import { isDomainError } from '@pleey/backend-primitives/errors';
import { GameErrorCode } from '@pleey/domain/errors';
import {
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  PartyHostAction,
  PartyRole,
  PartyRoundState,
  PartyRuntimePhase,
  PartyStatus,
} from '@pleey/domain/party';
import { z } from 'zod';
import { type PartyRoomClient, resetPartyView } from '../publication/native-party-publication.js';
import type { PartyMediaProjection } from '../state/party-media-projection.js';
import { PartyConnectionState, PartyRoomState } from '../state/party-room-state.js';
import type { PartyRoomDependencies } from './party-room-dependencies.js';

const command = z.strictObject({ commandId: z.uuid() });
const attachment = z.strictObject({
  protocolVersion: z.number().int(),
  partyId: z.uuid(),
  role: z.enum(PartyRole).optional(),
  intent: z.enum(PartyConnectionIntent),
  commandId: z.uuid(),
  displayName: z.string().trim().min(1).max(80).optional(),
  avatarSeed: z.string().min(1).max(128).optional(),
  password: z.string().max(72).optional(),
});

export class PartyRoom extends Room<{ state: PartyRoomState; client: PartyRoomClient; metadata: { partyId: string } }> {
  private readonly lane: PartyCommandLane;
  private ownership?: PartyOwnershipHandle;
  private content: PlayedPartyContent | null = null;
  private phaseTimer?: ReturnType<Room['clock']['setTimeout']>;
  private stopping = false;
  private dirty = true;
  private publicationQueued = false;
  private readonly ownershipLost = () => this.fail();

  constructor(
    private readonly dependencies: PartyRoomDependencies,
    private readonly media: PartyMediaProjection,
  ) {
    super();
    this.lane = dependencies.lanes.create();
  }

  async onCreate(options: unknown) {
    const parsed = z.object({ partyId: z.uuid() }).safeParse(options);
    if (!parsed.success) throw new ServerError(400, GameErrorCode.VALIDATION_FAILED);
    this.patchRate = null;
    this.autoDispose = false;
    this.maxClients = this.dependencies.maxConnectionsPerParty;
    this.maxMessagesPerSecond = this.dependencies.maxMessagesPerSecond;
    this.state = new PartyRoomState();
    try {
      const ownership = await this.dependencies.ownership.acquire(parsed.data.partyId);
      if (!ownership) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
      this.ownership = ownership;
      ownership.signal.addEventListener('abort', this.ownershipLost, { once: true });
      await this.dependencies.recovery.execute(ownership.authority);
      await this.reload();
      await this.setMetadata({ partyId: parsed.data.partyId });
      this.clock.setInterval(() => this.queuePublication(), this.dependencies.patchIntervalMs);
    } catch (error) {
      await this.onDispose();
      throw new ServerError(error instanceof ServerError ? error.code : 503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    }
    this.onMessage(
      PartyCommandKind.PASSWORD,
      command.extend({ password: z.string().min(6).max(72) }),
      async (client: PartyRoomClient, input, context) => {
        try {
          const actor = client.auth;
          if (actor?.role !== PartyRole.HOST) throw new ServerError(403, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
          const ownership = this.currentOwnership();
          await this.dependencies.publication.authorize(ownership, actor);
          const result = await this.dependencies.passwords.execute(
            { authority: ownership.authority, actor, commandId: input.commandId },
            this.lane,
            input.password,
          );
          if (!result.replayed) await this.lane.run(() => this.reload());
          return result.receipt;
        } catch (error) {
          if (isDomainError(error)) return context.reject({ code: error.code });
          if (error instanceof ServerError) return context.reject({ code: error.message });
          this.fail();
          return context.reject({ code: GameErrorCode.UNKNOWN_ERROR });
        }
      },
    );
    this.onMessage(
      'refresh-media',
      z.strictObject({ roundExecutionId: z.uuid() }),
      (client: PartyRoomClient, input, context) =>
        this.command(client, context, async (actor) => {
          await this.dependencies.publication.authorize(this.currentOwnership(), actor);
          if (input.roundExecutionId !== this.state.common.roundExecutionId)
            throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
          const projection = await this.dependencies.reader.read(this.currentOwnership().authority);
          Object.assign(this.state.common, await this.media.read(projection, true));
          this.dirty = true;
          // The grant is delivered by the guarded native patch, never in an unguarded acknowledgement.
          return { refreshed: true };
        }),
    );
    this.onMessage(
      PartyCommandKind.ANSWER,
      command.extend({ roundExecutionId: z.uuid(), selectedActionId: z.uuid() }),
      (client: PartyRoomClient, input, context) =>
        this.outcome(context, async () => {
          const actor = client.auth;
          if (actor?.role !== PartyRole.PLAYER) throw new ServerError(403, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
          return this.lane.runBatched(
            { authority: this.currentOwnership().authority, actor, ...input },
            this.acceptAnswers,
          );
        }),
    );
    this.onMessage(
      PartyCommandKind.HOST,
      command.extend({
        action: z.enum(PartyHostAction),
        roundExecutionId: z.uuid().nullable(),
      }),
      (client: PartyRoomClient, input, context) =>
        this.command(client, context, async (actor) => {
          if (actor.role !== PartyRole.HOST) throw new ServerError(403, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
          const result = await this.dependencies.host.execute({
            authority: this.currentOwnership().authority,
            actor,
            ...input,
          });
          if (!result.replayed) await this.reload();
          return result.receipt;
        }),
    );
    this.onMessage(
      PartyCommandKind.CONTROL,
      command.extend({ expectedGeneration: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }),
      (client: PartyRoomClient, input, context) =>
        this.command(client, context, async (actor) => {
          const result = await this.dependencies.participation.takeControl(
            { authority: this.currentOwnership().authority, actor, commandId: input.commandId },
            input.expectedGeneration,
          );
          if (!result.replayed) {
            const generation = result.receipt.controllerGeneration;
            if (generation === undefined) throw new Error('CONTROL_RECEIPT_GENERATION_MISSING');
            client.auth = { ...actor, controllerGeneration: generation };
          }
          this.state.common.revision = Math.max(this.state.common.revision, result.receipt.revision);
          this.dirty = true;
          return result.receipt;
        }),
    );
    this.onMessage(PartyCommandKind.LEAVE, command, (client: PartyRoomClient, input, context) =>
      this.command(client, context, async (actor) => {
        const result = await this.dependencies.participation.leave({
          authority: this.currentOwnership().authority,
          actor,
          ...input,
        });
        if (!result.replayed) await this.reload();
        return result.receipt;
      }),
    );
    this.onMessage(
      PartyCommandKind.KICK,
      command.extend({ participantId: z.uuid() }),
      (client: PartyRoomClient, input, context) =>
        this.command(client, context, async (actor) => {
          const result = await this.dependencies.participation.kick(
            { authority: this.currentOwnership().authority, actor, commandId: input.commandId },
            input.participantId,
          );
          if (!result.replayed) await this.reload();
          return result.receipt;
        }),
    );
  }

  async onJoin(client: PartyRoomClient, options: unknown, reservation: { userId?: string }) {
    resetPartyView(client);
    const version = z.object({ protocolVersion: z.number().int() }).safeParse(options);
    if (!version.success || version.data.protocolVersion !== PARTY_PROTOCOL_VERSION)
      throw new ServerError(426, 'CLIENT_UPDATE_REQUIRED');
    const input = attachment.safeParse(options);
    const identity = this.dependencies.transport.identityFor(client);
    if (
      !input.success ||
      !identity ||
      reservation?.userId !== identity.userId ||
      input.data.partyId !== this.currentOwnership().authority.partyId
    ) {
      throw new ServerError(403, 'PARTY_ACCESS_DENIED');
    }
    try {
      client.auth = await this.dependencies.attachment.execute(this.currentOwnership().authority, this.lane, {
        ...input.data,
        identity,
        connectionId: client.sessionId,
      });
      await this.lane.run(() => this.reload());
    } catch (error) {
      throw new ServerError(403, isDomainError(error) ? error.code : 'PARTY_ACCESS_DENIED');
    }
  }

  async onReconnect(client: PartyRoomClient) {
    resetPartyView(client);
    const identity = this.dependencies.transport.identityFor(client);
    if (!identity || !client.auth || identity.userId !== client.auth.userId)
      throw new ServerError(403, 'PARTY_ACCESS_DENIED');
    const actor = { ...client.auth, sessionId: identity.sessionId };
    try {
      await this.lane.run(() => this.dependencies.publication.authorize(this.currentOwnership(), actor));
    } catch {
      throw new ServerError(403, 'PARTY_ACCESS_DENIED');
    }
    client.auth = actor;
    this.dirty = true;
  }

  async onDrop(client: PartyRoomClient, code?: number) {
    if (this.stopping || !this.ownership?.held || code === 4001 || code === 4002) return;
    try {
      await this.allowReconnection(client, this.dependencies.reconnectionSeconds);
    } catch {
      /* Seat expiry changes no durable participation or controller grant. */
    }
  }

  onLeave(client: PartyRoomClient) {
    client.view?.dispose();
    this.state.connections.delete(client.sessionId);
  }

  async onDispose() {
    this.stopping = true;
    this.phaseTimer?.clear();
    this.ownership?.signal.removeEventListener('abort', this.ownershipLost);
    await this.lane.close();
    await this.ownership?.release();
  }

  onUncaughtException(error: RoomException) {
    if (!(error.cause instanceof ServerError) && !isDomainError(error.cause)) this.fail();
  }

  /** Called by server-side native matchMaker.remoteRoomCall, never registered as a client message. */
  async expireIdentity(operation: ExpiringParticipation): Promise<void> {
    await this.lane.run(async () => {
      await this.dependencies.identities.expire(this.currentOwnership().authority, operation);
      await this.reload();
    });
  }

  async transferIdentity(operation: IdentityTransferAction): Promise<void> {
    await this.lane.run(async () => {
      await this.dependencies.identities.transfer(this.currentOwnership().authority, operation);
      await this.reload();
    });
  }

  private readonly acceptAnswers = async (inputs: readonly SubmitPartyAnswer[]) => {
    this.currentOwnership();
    const stage = this.content?.stages[this.state.common.stagePosition];
    const results = await this.dependencies.answers.acceptBatch(inputs, stage);
    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      this.dependencies.projector.acceptAnswer(this.state, result.value);
      this.dirty ||= !result.value.replayed;
    }
    if (this.state.host.eligibleCount > 0 && this.state.host.submittedCount >= this.state.host.eligibleCount)
      await this.reload();
    return results.map((result) =>
      result.status === 'fulfilled' ? { status: 'fulfilled' as const, value: result.value.receipt } : result,
    );
  };

  private async command<T>(
    client: PartyRoomClient,
    context: MessageContext,
    effect: (actor: PartyCommandActor) => Promise<T>,
  ) {
    const actor = client.auth;
    if (!actor) return context.reject({ code: 'AUTHENTICATION_REQUIRED' });
    return this.outcome(context, () =>
      this.lane.run(async () => {
        this.currentOwnership();
        return effect(actor);
      }),
    );
  }

  private async outcome<T>(context: MessageContext, effect: () => Promise<T>) {
    try {
      return await effect();
    } catch (error) {
      if (isDomainError(error)) return context.reject({ code: error.code });
      if (error instanceof ServerError) return context.reject({ code: error.message });
      this.fail();
      return context.reject({ code: GameErrorCode.UNKNOWN_ERROR });
    }
  }

  private currentOwnership(): PartyOwnershipHandle {
    if (this.stopping || !this.ownership?.held) throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    return this.ownership;
  }

  private async reload(): Promise<void> {
    const projection = await this.dependencies.refresh.execute(this.currentOwnership().authority);
    this.content = projection.content;
    this.dependencies.projector.replace(this.state, projection, await this.media.read(projection));
    this.autoDispose = projection.status === PartyStatus.ENDED;
    this.dirty = true;
    this.armTimer(projection);
  }

  private armTimer(projection: PartyProjection): void {
    this.phaseTimer?.clear();
    const lifecycle = projection.runtime.lifecycle;
    if (projection.status !== PartyStatus.ACTIVE || lifecycle.phase !== PartyRuntimePhase.STAGE || !projection.round)
      return;
    const event = projection.round.state === PartyRoundState.READING ? PartyTimerEvent.OPEN : PartyTimerEvent.CLOSE;
    const deadline = event === PartyTimerEvent.OPEN ? lifecycle.reading?.endsAtEpochMs : lifecycle.stageEndsAtEpochMs;
    if (deadline == null) return;
    const executionId = projection.round.id;
    this.phaseTimer = this.clock.setTimeout(
      () => {
        void this.advanceTimer(executionId, event);
      },
      Math.max(1, deadline - projection.databaseTimeMs),
    );
  }

  private async advanceTimer(executionId: string, event: PartyTimerEvent.OPEN | PartyTimerEvent.CLOSE) {
    try {
      await this.lane.run(async () => {
        await this.dependencies.timers.advance(this.currentOwnership().authority, executionId, event);
        await this.reload();
      });
    } catch (error) {
      if (isDomainError(error) && error.context?.reason === 'commandQueueFull') {
        this.phaseTimer = this.clock.setTimeout(() => {
          void this.advanceTimer(executionId, event);
        }, this.dependencies.patchIntervalMs);
      } else if (!this.stopping) this.fail();
    }
  }

  private queuePublication(): void {
    if (
      this.stopping ||
      this.publicationQueued ||
      (!this.dirty &&
        !this.clients.some(
          (client) => client.state === ClientState.JOINED && !this.state.connections.has(client.sessionId),
        ))
    )
      return;
    this.publicationQueued = true;
    void this.lane
      .run(async () => {
        await this.dependencies.publication.publish(this, this.currentOwnership(), (client, grant) =>
          this.grantView(client, grant),
        );
        this.dirty = false;
      })
      .catch((error) => {
        if (!(isDomainError(error) && error.context?.reason === 'commandQueueFull') && !this.stopping) this.fail();
      })
      .finally(() => {
        this.publicationQueued = false;
      });
  }

  private grantView(client: PartyRoomClient, grant: PartyPublicationGrant): void {
    const actor = client.auth;
    const view = client.view;
    if (!actor || !view) throw new Error('PARTY_VIEW_AUTHORITY_MISSING');
    const connection = this.state.connections.get(client.sessionId) ?? new PartyConnectionState();
    Object.assign(connection, {
      role: actor.role,
      participantId: actor.role === PartyRole.PLAYER ? actor.participantId : '',
      canControl: grant.canControl,
      controllerGeneration: grant.controllerGeneration,
    });
    this.state.connections.set(client.sessionId, connection);
    view.add(connection);
    view.add(this.state.common);
    if (actor.role === PartyRole.HOST) view.add(this.state.host);
    else {
      const personal = this.state.personal.get(actor.participantId);
      if (personal) view.add(personal);
    }
  }

  private fail(): void {
    if (this.stopping) return;
    this.stopping = true;
    this.dependencies.reportFailure();
    void this.disconnect(4001).catch(() => this.dependencies.reportFailure());
  }
}
