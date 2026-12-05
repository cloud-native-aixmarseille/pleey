import type { PartyId, PartyPin } from '@pleey/domain/party';
import type { PartyConnectionIdentity } from './party-admission.js';

export interface PartyEntry {
  readonly partyId: PartyId;
  readonly pin: PartyPin;
  readonly passwordRequired: boolean;
}

export const PartyEntryReaderProvider = Symbol('PartyEntryReader');
export interface PartyEntryReader {
  find(pin: PartyPin, identity: PartyConnectionIdentity): Promise<PartyEntry | null>;
}
