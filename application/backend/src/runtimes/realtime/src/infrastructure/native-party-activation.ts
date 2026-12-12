import { matchMaker, ServerError } from '@colyseus/core';
import { Injectable } from '@nestjs/common';
import type { DistributedRealtime } from '../lifecycle/distributed-realtime.js';

type RoomListing = Awaited<ReturnType<typeof matchMaker.createRoom>>;

/** Shares in-flight creation only; Colyseus remains the room registry and lifecycle owner. */
@Injectable()
export class NativePartyActivation {
  private readonly pending = new Map<string, Promise<RoomListing>>();
  constructor(private readonly distributed?: DistributedRealtime) {}

  activate(partyId: string): Promise<RoomListing> {
    const pending = this.pending.get(partyId);
    if (pending) return pending;
    const activation = this.findOrCreate(partyId)
      .catch(() => {
        // Native asynchronous IPC can discard the original error code, including a creation race.
        // This boundary establishes execution availability; admission owns business rejections.
        throw new ServerError(503, 'PARTY_COMMAND_NOT_AVAILABLE');
      })
      .finally(() => this.pending.delete(partyId));
    this.pending.set(partyId, activation);
    return activation;
  }

  private async findOrCreate(partyId: string): Promise<RoomListing> {
    if (this.distributed) {
      const location = await this.distributed.executions.resolve(this.distributed.installationId, partyId);
      if (location.processId) {
        const [room] = await matchMaker.query({
          name: 'party',
          partyId,
          processId: location.processId,
          private: false,
        });
        if (room) return room;
      }
      if (location.mayCreate) return matchMaker.createRoom('party', { partyId });
      // Publication can lag a live lease or a prepared successor. Do not contend for
      // the fleet's mutation locks on every connection while ownership is still occupied.
      // A recovery request still rechecks the fresh facts under its own locks.
      if (location.mayRecover) await this.distributed.recovery.request(this.distributed.installationId, partyId);
      throw new ServerError(503, 'PARTY_COMMAND_NOT_AVAILABLE');
    }
    const [existing] = await matchMaker.query({ name: 'party', partyId });
    return existing ?? matchMaker.createRoom('party', { partyId });
  }
}
