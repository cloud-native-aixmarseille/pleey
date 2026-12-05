import { matchMaker } from '@colyseus/core';
import { Injectable } from '@nestjs/common';

type RoomListing = Awaited<ReturnType<typeof matchMaker.createRoom>>;

/** Shares in-flight creation only; Colyseus remains the room registry and lifecycle owner. */
@Injectable()
export class NativePartyActivation {
  private readonly pending = new Map<string, Promise<RoomListing>>();

  activate(partyId: string): Promise<RoomListing> {
    const pending = this.pending.get(partyId);
    if (pending) return pending;
    const activation = this.findOrCreate(partyId).finally(() => this.pending.delete(partyId));
    this.pending.set(partyId, activation);
    return activation;
  }

  private async findOrCreate(partyId: string): Promise<RoomListing> {
    const [existing] = await matchMaker.query({ name: 'party', partyId });
    return existing ?? matchMaker.createRoom('party', { partyId });
  }
}
