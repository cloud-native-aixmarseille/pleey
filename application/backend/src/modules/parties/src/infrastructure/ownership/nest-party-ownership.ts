import type { Locks } from '@nestjs/locks';
import type { PartyOwnership, PartyOwnershipHandle } from '../../application/shared/ports/party-ownership.js';

export class NestPartyOwnership implements PartyOwnership {
  constructor(
    private readonly locks: Locks,
    private readonly workerInstanceId: string,
    private readonly leaseDurationMs: number,
  ) {}

  async acquire(partyId: string, signal?: AbortSignal): Promise<PartyOwnershipHandle | null> {
    const lock = await this.locks.acquire(partyId, { ttl: this.leaseDurationMs, signal });
    if (!lock) return null;
    return {
      authority: {
        partyId,
        workerInstanceId: this.workerInstanceId,
        generation: lock.fencingToken,
        leaseToken: lock.owner,
      },
      signal: lock.signal,
      get held() {
        return lock.held;
      },
      release: async () => {
        await lock.release();
      },
    };
  }
}
