import { DEFAULT_PARTY_SETTINGS, PartyStatus } from '@pleey/domain/party';
import type { PartyAdmissionPolicy } from '../../domain/player/services/party-admission-policy.js';

type AdmissionFacts = Parameters<PartyAdmissionPolicy['assertNewPlayer']>[0];

export class PartyAdmissionFixture {
  facts(overrides: Partial<AdmissionFacts> = {}): AdmissionFacts {
    return {
      partyId: 'party',
      partyStatus: PartyStatus.WAITING,
      activePartyId: null,
      hostIsPlayer: false,
      displayName: 'Player',
      settings: { ...DEFAULT_PARTY_SETTINGS },
      passwordResetRequired: false,
      ...overrides,
    };
  }
}
