import type { PartyCommandLane, PartyCommandLaneFactory } from '../application/shared/ports/party-command-lane.js';
import { QueuedPartyCommandLane } from '../infrastructure/runtime/queued-party-command-lane.js';

export class QueuedPartyCommandLaneFactory implements PartyCommandLaneFactory {
  constructor(private readonly maximumPending: number) {}
  create(): PartyCommandLane {
    return new QueuedPartyCommandLane(this.maximumPending);
  }
}
