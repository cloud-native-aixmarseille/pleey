import type { PartyId } from '@pleey/domain/party';
import type { PlayerPartyObservation } from '../../../domain/player/entities/player-party-observation.js';

export abstract class PlayerPartyObservationReaderPort {
  abstract findPlayerObservationByPartyId(partyId: PartyId): Promise<PlayerPartyObservation | null>;
}
