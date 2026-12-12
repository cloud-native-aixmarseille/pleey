import { createHash } from 'node:crypto';
import { ClientState, CloseCode, type MessageContext, Room, type RoomException, ServerError } from '@colyseus/core';
import type { ExpiringParticipation, IdentityTransferAction } from '@pleey/backend-identity/application';
import {
  type PartyCommandActor,
  type PartyCommandLane,
  type PartyOwnershipHandle,
  type PartyProjection,
  type PartyPublicationGrant,
  type PartyReattachmentReady,
  type SubmitPartyAnswer,
} from '@pleey/backend-parties/application';
import type { PartyTimerFacts, PlayedPartyContent } from '@pleey/backend-parties/domain';
import { PartyTimerEvent } from '@pleey/backend-parties/domain';
import { type PartyTransfer, PartyTransferState } from '@pleey/backend-parties/lifecycle';
import { isDomainError } from '@pleey/backend-primitives/errors';
import { GameErrorCode } from '@pleey/domain/errors';
import {
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  PartyHostAction,
  PartyLifecycleMessage,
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
  reconnectionProof: z.string().max(256).optional(),
});

export class PartyRoom extends Room<{
  state: PartyRoomState;
  client: PartyRoomClient;
  metadata: { partyId: string; reservedConnections: number };
}> {
  private readonly lane: PartyCommandLane;
  private ownership?: PartyOwnershipHandle;
  private content: PlayedPartyContent | null = null;
  private completionFacts: PartyTimerFacts | null = null;
  private phaseTimer?: ReturnType<Room['clock']['setTimeout']>;
  private stopping = false;
  private quiescing = false;
  private cutoverCommitted = false;
  private preparedOperationId: string | null = null;
  private transferringOperationId: string | null = null;
  private reservedConnections = 1;
  private reservationRelease?: ReturnType<Room['clock']['setTimeout']>;
  private dirty = true;
  private publicationQueued = false;
  private releaseRoomResources?: () => void;
  private disposal?: Promise<void>;
  private readonly ownershipLost = () => {
    if (this.quiescing) {
      void this.lane
        .run(async () => {
          if (!this.cutoverCommitted) this.fail();
        })
        .catch(() => this.fail());
    } else this.fail();
  };

  constructor(
    private readonly dependencies: PartyRoomDependencies,
    private readonly media: PartyMediaProjection,
  ) {
    super();
    this.lane = dependencies.lanes.create();
  }

  async onCreate(options: unknown) {
    const parsed = z
      .object({
        partyId: z.uuid(),
        preparationOperationId: z.uuid().optional(),
        sourceRoomId: z.string().max(128).nullable().optional(),
        reservedConnections: z.number().int().min(0).max(this.dependencies.maxConnectionsPerParty).optional(),
      })
      .safeParse(options);
    if (!parsed.success) throw new ServerError(400, GameErrorCode.VALIDATION_FAILED);
    this.reservedConnections = parsed.data.reservedConnections ?? 1;
    const preparation =
      parsed.data.preparationOperationId && this.dependencies.distributed
        ? await this.dependencies.distributed.transfers.read(parsed.data.preparationOperationId)
        : null;
    this.releaseRoomResources = this.dependencies.distributed?.trackRoom(
      parsed.data.partyId,
      this.roomId,
      () => Math.max(this.reservedConnections, this.clients.length),
      preparation,
    );
    this.patchRate = null;
    this.autoDispose = false;
    this.maxClients = this.dependencies.maxConnectionsPerParty;
    this.maxMessagesPerSecond = this.dependencies.maxMessagesPerSecond;
    this.state = new PartyRoomState();
    try {
      if (parsed.data.preparationOperationId) {
        const distributed = this.dependencies.distributed;
        if (!distributed) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
        const worker = await distributed.workers.read(distributed.installationId, distributed.workerInstanceId);
        if (!worker) throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
        // Native batched configuration defers persistence until Colyseus records the new room.
        await this.setMatchmaking({ locked: true, private: true });
        this.preparedOperationId = parsed.data.preparationOperationId;
        await distributed.transfers.prepare({
          operationId: this.preparedOperationId,
          workerInstanceId: worker.id,
          workerGeneration: worker.generation,
          roomId: this.roomId,
          sourceRoomId: parsed.data.sourceRoomId ?? null,
        });
        this.content = await distributed.transfers.content(this.preparedOperationId);
        await this.setMetadata({ partyId: parsed.data.partyId, reservedConnections: this.reservedConnections });
      } else {
        const ownership = await this.dependencies.ownership.acquire(parsed.data.partyId);
        if (!ownership) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
        this.ownership = ownership;
        ownership.signal.addEventListener('abort', this.ownershipLost, { once: true });
        await this.dependencies.recovery.execute(ownership.authority);
        await this.reload();
        await this.setMetadata({ partyId: parsed.data.partyId, reservedConnections: this.reservedConnections });
        this.clock.setInterval(() => this.queuePublication(), this.dependencies.patchIntervalMs);
      }
    } catch (error) {
      await this.onDispose();
      throw new ServerError(error instanceof ServerError ? error.code : 503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    }
    this.onMessage(
      PartyLifecycleMessage.READY,
      z.strictObject({
        operationId: z.uuid(),
        controllerGeneration: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      }),
      (client: PartyRoomClient, input, context) =>
        this.outcome(context, async () => {
          const actor = client.auth;
          if (
            !actor ||
            !this.dependencies.distributed ||
            input.operationId !== this.transferringOperationId ||
            input.controllerGeneration !== actor.controllerGeneration
          )
            throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
          await this.lane.runBatched({ operationId: input.operationId, actor }, this.confirmReattachments);
          return { ready: true };
        }),
    );
    this.onMessage(
      PartyCommandKind.PASSWORD,
      command.extend({ password: z.string().min(6).max(72) }),
      async (client: PartyRoomClient, input, context) => {
        try {
          if (this.quiescing) throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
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
            { afterAccepted: this.completeAnswers, flushAtSize: this.state.host.eligibleCount },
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
    if (this.quiescing || this.preparedOperationId)
      throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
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
    this.dependencies.distributed?.assertConnectionCapacity();
    try {
      const attached = await this.dependencies.attachment.execute(this.currentOwnership().authority, this.lane, {
        ...input.data,
        identity,
        connectionId: client.sessionId,
      });
      client.auth = attached.actor;
      // Existing membership changes no shared content. Do not delay its native handshake
      // behind other attachments. Publication still authorizes every connection under SQL locks.
      if (attached.revision > this.state.common.revision) {
        await this.lane.run(async () => {
          if (attached.revision > this.state.common.revision) await this.reload();
        });
      }
      this.dirty = true;
    } catch (error) {
      throw new ServerError(403, isDomainError(error) ? error.code : 'PARTY_ACCESS_DENIED');
    }
  }

  async onReconnect(client: PartyRoomClient) {
    if (this.quiescing) throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    resetPartyView(client);
    const identity = this.dependencies.transport.identityFor(client);
    if (!identity || !client.auth || identity.userId !== client.auth.userId)
      throw new ServerError(403, 'PARTY_ACCESS_DENIED');
    this.dependencies.distributed?.assertConnectionCapacity();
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
    if (this.stopping || !this.ownership?.held || code === CloseCode.SERVER_SHUTDOWN || code === CloseCode.WITH_ERROR)
      return;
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

  onDispose(): Promise<void> {
    this.disposal ??= this.disposeResources();
    return this.disposal;
  }

  private async disposeResources(): Promise<void> {
    this.stopping = true;
    this.phaseTimer?.clear();
    this.ownership?.signal.removeEventListener('abort', this.ownershipLost);
    await this.lane.close();
    try {
      await this.ownership?.release();
    } finally {
      this.releaseRoomResources?.();
    }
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

  /** Server-side Colyseus RPCs, never client message handlers. */
  async cutoverParty(operationId: string): Promise<PartyTransfer> {
    const distributed = this.dependencies.distributed;
    if (!distributed || this.preparedOperationId) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    if (this.transferringOperationId && this.transferringOperationId !== operationId)
      throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    this.transferringOperationId = operationId;
    this.quiescing = true;
    this.phaseTimer?.clear();
    await this.setMatchmaking({ locked: true, private: true });
    return this.lane.run(async () => {
      if (this.cutoverCommitted) {
        const current = await distributed.transfers.read(operationId);
        if (!current) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
        return current;
      }
      const controllers = this.clients.flatMap((client) => {
        const actor = client.auth;
        if (!actor || client.state !== ClientState.JOINED) return [];
        return [
          {
            role: actor.role,
            userId: actor.userId,
            participantId: actor.role === PartyRole.PLAYER ? actor.participantId : null,
            controllerId: actor.controllerId,
            controllerGeneration: actor.controllerGeneration,
            proofHash: createHash('sha256').update(`${this.roomId}:${client.reconnectionToken}`).digest('hex'),
          },
        ];
      });
      try {
        await distributed.reserveDestination(operationId, this.clients.length);
        const transferred = await distributed.transfers.cutover(
          operationId,
          this.currentOwnership().authority,
          controllers,
        );
        this.cutoverCommitted = true;
        return transferred;
      } catch (error) {
        const transfer = await distributed.transfers.read(operationId);
        if (
          transfer &&
          [
            PartyTransferState.FINISHING,
            PartyTransferState.TRANSFERRED,
            PartyTransferState.ACTIVE,
            PartyTransferState.COMPLETED,
          ].includes(transfer.state)
        ) {
          this.cutoverCommitted = true;
          return transfer;
        }
        await distributed.transfers.retainSource(operationId, this.currentOwnership().authority);
        this.quiescing = false;
        this.transferringOperationId = null;
        await this.reload();
        await this.setMatchmaking({ locked: false, private: false });
        throw error;
      }
    });
  }

  async reservePreparation(operationId: string, connections: number): Promise<void> {
    return this.lane.run(async () => {
      const distributed = this.dependencies.distributed;
      if (
        !distributed ||
        this.preparedOperationId !== operationId ||
        this.ownership ||
        !Number.isSafeInteger(connections) ||
        connections < 0 ||
        connections > this.maxClients
      )
        throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
      const transfer = await distributed.transfers.read(operationId);
      if (
        !transfer ||
        transfer.destinationWorkerInstanceId !== distributed.workerInstanceId ||
        transfer.destinationRoomId !== this.roomId ||
        transfer.state !== PartyTransferState.PREPARED
      )
        throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
      // The local check and reservation update are synchronous. Concurrent native
      // preparations and joins cannot both spend the same process capacity.
      distributed.reserveRoom(this.roomId, connections, transfer);
      this.reservedConnections = connections;
      await this.setMetadata({ ...this.metadata, reservedConnections: connections });
    });
  }

  async activateParty(operationId: string): Promise<PartyTransfer> {
    const distributed = this.dependencies.distributed;
    if (!distributed || (this.preparedOperationId !== operationId && this.transferringOperationId !== operationId))
      throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    return this.lane.run(async () => {
      const transfer = await distributed.transfers.read(operationId);
      if (!transfer) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
      if (!this.ownership) {
        const ownership = await this.dependencies.ownership.acquire(transfer.partyId, undefined, {
          operationId,
          roomId: this.roomId,
          generation: transfer.destinationGeneration ?? 0,
        });
        if (!ownership) throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
        this.ownership = ownership;
        ownership.signal.addEventListener('abort', this.ownershipLost, { once: true });
        await this.dependencies.recovery.execute(ownership.authority);
      }
      const activated = await distributed.transfers.activate(operationId, this.currentOwnership().authority);
      await this.reload();
      this.state.common.handoverOperationId = operationId;
      this.transferringOperationId = operationId;
      if (this.preparedOperationId) {
        this.preparedOperationId = null;
        this.clock.setInterval(() => this.queuePublication(), this.dependencies.patchIntervalMs);
      }
      await this.setMatchmaking({ locked: false, private: false });
      return activated;
    });
  }

  async resumeTransferredParty(operationId: string): Promise<PartyTransfer> {
    const distributed = this.dependencies.distributed;
    if (!distributed) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    return this.lane.run(async () => {
      if (this.quiescing) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
      const transfer = await distributed.transfers.resume(operationId, this.currentOwnership().authority);
      // Persistence validates destination authority and duplicate calls. The browser barrier may finish
      // before source settlement completes the operation, so retire its native correlation here.
      if (transfer.resumeAfterMs === null && this.transferringOperationId === operationId) {
        this.transferringOperationId = null;
        this.state.common.handoverOperationId = '';
        // Keep capacity for late reattachments through the existing native reconnection allowance.
        this.reservationRelease?.clear();
        this.reservationRelease = this.clock.setTimeout(() => {
          void this.setMetadata({ ...this.metadata, reservedConnections: 0 })
            .then(() => {
              this.reservedConnections = 0;
            })
            .catch(() => this.fail());
        }, this.dependencies.reconnectionSeconds * 1000);
        await this.reload();
      }
      return transfer;
    });
  }

  async disposeTransferredParty(operationId: string, sourceGeneration: number): Promise<void> {
    const distributed = this.dependencies.distributed;
    if (!distributed || !this.ownership || this.ownership.authority.generation !== sourceGeneration)
      throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    await distributed.transfers.authorizeSourceDisposal({
      operationId,
      installationId: distributed.installationId,
      workerInstanceId: distributed.workerInstanceId,
      partyId: this.ownership.authority.partyId,
      sourceGeneration,
    });
    this.quiescing = true;
    this.cutoverCommitted = true;
    this.phaseTimer?.clear();
    await this.setMatchmaking({ locked: true, private: true });
    await this.disconnect(CloseCode.SERVER_SHUTDOWN);
  }

  async retireCompletedExecution(): Promise<void> {
    const distributed = this.dependencies.distributed;
    if (!distributed || !this.ownership || this.stopping || this.preparedOperationId) return;
    if (!(await distributed.retirement.mayRetireCompleted(this.ownership.authority))) return;
    this.quiescing = true;
    this.phaseTimer?.clear();
    await this.setMatchmaking({ locked: true, private: true });
    await this.lane.run(async () => {});
    await this.disconnect(CloseCode.SERVER_SHUTDOWN);
  }

  async reconcilePreparation(): Promise<void> {
    if (this.preparedOperationId && !this.ownership) await this.discardPreparation(this.preparedOperationId);
  }

  async discardPreparation(operationId: string): Promise<void> {
    if (!this.dependencies.distributed || this.preparedOperationId !== operationId || this.ownership)
      throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    if (
      !(await this.dependencies.distributed.transfers.mayDiscardPreparation(
        operationId,
        this.dependencies.distributed.workerInstanceId,
        this.roomId,
      ))
    )
      return;
    await this.disconnect(CloseCode.SERVER_SHUTDOWN);
  }

  private readonly confirmReattachments = async (inputs: readonly PartyReattachmentReady[]) => {
    const distributed = this.dependencies.distributed;
    if (!distributed) throw new ServerError(409, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
    return distributed.readiness.confirm(this.currentOwnership().authority, inputs);
  };

  private readonly acceptAnswers = async (inputs: readonly SubmitPartyAnswer[]) => {
    this.currentOwnership();
    const stage = this.content?.stages[this.state.common.stagePosition];
    const results = await this.dependencies.answers.acceptBatch(inputs, stage);
    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      this.dependencies.projector.acceptAnswer(this.state, result.value);
      this.dirty ||= !result.value.replayed;
    }
    return results.map((result) =>
      result.status === 'fulfilled' ? { status: 'fulfilled' as const, value: result.value.receipt } : result,
    );
  };

  private readonly completeAnswers = async (): Promise<void> => {
    try {
      // Reuse the core completion policy for this cached hint. Refresh validates fresh, locked facts.
      if (
        this.completionFacts &&
        this.dependencies.timerPolicy.decide(
          {
            ...this.completionFacts,
            admittedCount: this.state.host.eligibleCount,
            answeredCount: this.state.host.submittedCount,
          },
          PartyTimerEvent.COMPLETE,
        )
      )
        await this.reload(this.state.common.roundExecutionId);
    } catch {
      // Answer receipts already describe committed results. A failed projection requires reconstruction,
      // not a false rejection of those answers or release of later commands onto a broken room.
      this.fail();
    }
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
      if (this.quiescing || this.preparedOperationId)
        throw new ServerError(503, GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE);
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

  private async reload(completionRoundIdHint?: string): Promise<void> {
    const projection = await this.dependencies.refresh.execute(
      this.currentOwnership().authority,
      completionRoundIdHint,
    );
    this.content = projection.content;
    this.completionFacts = projection.round
      ? {
          status: projection.status,
          phase: projection.runtime.lifecycle.phase,
          roundState: projection.round.state,
          nowMs: projection.databaseTimeMs,
          readingEndsAtMs: projection.runtime.lifecycle.reading?.endsAtEpochMs ?? null,
          closesAtMs: projection.runtime.lifecycle.stageEndsAtEpochMs,
          allowOptionChangeAfterVoting: projection.settings.allowOptionChangeAfterVoting,
          admittedCount: 0,
          answeredCount: 0,
        }
      : null;
    this.dependencies.projector.replace(this.state, projection, await this.media.read(projection));
    this.autoDispose = projection.status === PartyStatus.ENDED;
    this.dirty = true;
    this.armTimer(projection);
  }

  private armTimer(projection: PartyProjection): void {
    this.phaseTimer?.clear();
    if (this.quiescing || this.preparedOperationId) return;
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
      this.quiescing ||
      this.preparedOperationId ||
      this.publicationQueued ||
      (!this.dirty &&
        !this.clients.some(
          // A native reconnect retains its connection record but starts with an empty
          // authorized view. Its JOINED acknowledgement may arrive after dirty clears.
          (client) => client.state === ClientState.JOINED && !client.view?.has(this.state.common),
        ))
    )
      return;
    this.publicationQueued = true;
    void this.lane
      .observe(async () => {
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
    // Re-adding an existing native view requests a full snapshot. Retain its visibility
    // so Colyseus sends deltas, while publication still rechecks access under SQL locks.
    if (!view.has(connection)) view.add(connection);
    if (!view.has(this.state.common)) view.add(this.state.common);
    if (actor.role === PartyRole.HOST) {
      if (!view.has(this.state.host)) view.add(this.state.host);
    } else {
      const personal = this.state.personal.get(actor.participantId);
      if (personal && !view.has(personal)) view.add(personal);
    }
  }

  private fail(): void {
    if (this.stopping) return;
    this.stopping = true;
    this.dependencies.reportFailure();
    void this.disconnect(CloseCode.SERVER_SHUTDOWN).catch(() => this.dependencies.reportFailure());
  }
}
