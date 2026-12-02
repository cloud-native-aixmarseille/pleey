import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { ThemeFixtureFactory } from '@pleey/backend-themes/testing';
import { DEFAULT_PARTY_SETTINGS, PartyStatus } from '@pleey/domain/party';
import type { HostPartyObservation } from '../../domain/host/entities/host-party-observation.js';

export class PartyObservationFixtureFactory {
  createHost(overrides: Partial<HostPartyObservation> = {}): HostPartyObservation {
    return {
      isPrivate: true,
      partyId: backendTestIdentifiers.party(1),
      gameId: backendTestIdentifiers.game(1),
      pin: backendTestIdentifiers.partyPin('123456'),
      status: PartyStatus.WAITING,
      settings: DEFAULT_PARTY_SETTINGS,
      themeDocument: new ThemeFixtureFactory().createDocument(),
      host: { userId: backendTestIdentifiers.user(1), username: 'Host', avatarUri: null },
      players: [],
      context: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      ...overrides,
    };
  }
}
