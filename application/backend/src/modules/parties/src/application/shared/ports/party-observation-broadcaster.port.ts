import type { PartyObservationSnapshot } from '../entities/party-observation-snapshot.js';

export abstract class PartyObservationBroadcasterPort {
  abstract publish(snapshot: PartyObservationSnapshot): Promise<void>;
}
