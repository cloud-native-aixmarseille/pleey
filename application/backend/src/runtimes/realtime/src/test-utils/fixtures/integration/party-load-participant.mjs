import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, CloseCode } from '@colyseus/sdk';
import { PartyConnectionIntent, PartyLifecycleMessage, PartyStatus } from '@pleey/domain/party';

/** Native protocol load driver. Browser recovery and rendering have separate Playwright coverage. */
export class PartyLoadParticipant {
  constructor(address, headers, request) {
    this.client = new Client(address, {
      headers,
      fetchFn: (input, options) => this.fetch(input, options),
    });
    this.request = request;
    this.rooms = [];
    this.readyOperations = new Set();
    this.closed = false;
  }

  async fetch(input, options) {
    const recovery = this.recovery;
    const startedAt = Date.now();
    let status = 0;
    try {
      const response = await fetch(input, { ...options, signal: AbortSignal.timeout(5000) });
      status = response.status;
      return response;
    } finally {
      if (recovery)
        recovery.requests.push({
          method: new URL(input instanceof Request ? input.url : input).pathname.match(/\/matchmake\/([^/]+)\//)?.[1],
          startedAt,
          endedAt: Date.now(),
          status,
        });
    }
  }

  async join() {
    this.bind(await this.client.joinOrCreate('party', this.request));
  }

  bind(room) {
    this.room = room;
    this.rooms.push(room);
    this.fresh = false;
    if (this.recovery && this.recovery.interruptedAt !== null) this.recovery.joinedAt ??= Date.now();
    room.reconnection.enabled = Boolean(this.recovery);
    room.reconnection.minUptime = 0;
    room.reconnection.maxRetries = 3;
    room.reconnection.maxDelay = 500;
    room.reconnection.maxEnqueuedMessages = 0;
    room.onDrop(() => this.interrupted());
    room.onReconnect(() => {
      this.fresh = false;
    });
    room.onLeave((code) => {
      if (this.closed || !this.recovery || this.room !== room) return;
      this.interrupted();
      this.reattaching = this.reattach(room.reconnectionToken, code !== CloseCode.SERVER_SHUTDOWN).catch((error) => {
        this.recovery.failure = error instanceof Error ? error.message : 'Reattachment failed';
      });
    });
    room.onStateChange(() => {
      this.fresh = true;
      this.inspect();
    });
  }

  arm(kind) {
    this.recovery = {
      kind,
      partyId: this.request.partyId,
      interruptedAt: null,
      reattachmentAt: null,
      joinedAt: null,
      freshAt: null,
      usableAt: null,
      attempts: 0,
      requests: [],
      failure: null,
    };
    this.room.reconnection.enabled = true;
  }

  interrupted() {
    if (this.recovery) this.recovery.interruptedAt ??= Date.now();
    this.fresh = false;
  }

  inspect() {
    const room = this.room;
    const state = room.state;
    const controller = state?.connections?.get(room.sessionId);
    if (!this.fresh || !controller || !this.recovery || this.closed) return;
    if (this.recovery.interruptedAt !== null) this.recovery.freshAt ??= Date.now();
    const operationId = state.common.handoverOperationId;
    const key = `${operationId}:${controller.controllerGeneration}`;
    if (operationId && controller.canControl && !this.readyOperations.has(key)) {
      this.readyOperations.add(key);
      void room
        .request(PartyLifecycleMessage.READY, { operationId, controllerGeneration: controller.controllerGeneration })
        .catch(() => this.readyOperations.delete(key));
    }
    if (this.recovery.interruptedAt === null || this.recovery.usableAt !== null) return;
    const usable =
      this.recovery.kind === 'crash'
        ? state.common.status === PartyStatus.PAUSED
        : controller.canControl && state.common.status === PartyStatus.ACTIVE;
    if (usable) this.recovery.usableAt = Date.now();
  }

  async reattach(proof, mayReconnect) {
    this.recovery.reattachmentAt ??= Date.now();
    const commandId = randomUUID();
    const deadline = Date.now() + 30000;
    let attempt = 0;
    while (!this.closed && Date.now() < deadline) {
      this.recovery.attempts++;
      try {
        const room =
          (mayReconnect ? await this.client.reconnect(proof).catch(() => null) : null) ??
          (await this.client.joinOrCreate('party', {
            ...this.request,
            intent: PartyConnectionIntent.REATTACH,
            commandId,
            reconnectionProof: proof,
          }));
        this.bind(room);
        return;
      } catch (error) {
        if (error?.code === 403 || error?.code === 426) throw error;
        await delay(Math.min(2000, 250 * 2 ** Math.min(attempt++, 3)));
      }
    }
    if (!this.closed) throw new Error('Reattachment exceeded its deadline');
  }

  interrupt() {
    this.interrupted();
    this.room.connection.close(CloseCode.MAY_TRY_RECONNECT, 'Synthetic network interruption');
  }

  async result() {
    const deadline = Date.now() + 30000;
    while (!this.recovery.usableAt && !this.recovery.failure && Date.now() < deadline) await delay(20);
    return {
      ...this.recovery,
      duration: this.recovery.usableAt
        ? this.recovery.usableAt - this.recovery.interruptedAt
        : Date.now() - (this.recovery.interruptedAt ?? deadline - 30000),
      failure: this.recovery.failure ?? (this.recovery.usableAt ? null : 'Recovery exceeded its deadline'),
    };
  }

  async close() {
    this.closed = true;
    await Promise.all(this.rooms.map((room) => room.leave().catch(() => {})));
    await this.reattaching;
    // A native connection attempt can have finished while shutdown was waiting for it.
    await Promise.all(this.rooms.map((room) => room.leave().catch(() => {})));
  }
}
