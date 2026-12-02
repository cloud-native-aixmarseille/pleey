import type { PartyId } from '@pleey/domain/party';
import type { HostPartyObservation } from '../../../domain/host/entities/host-party-observation.js';

export abstract class HostPartyObservationReaderPort {
  abstract findHostObservationByPartyId(partyId: PartyId): Promise<HostPartyObservation | null>;
}
