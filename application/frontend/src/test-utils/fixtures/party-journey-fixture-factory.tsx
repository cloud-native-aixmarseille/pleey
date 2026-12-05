import type { PropsWithChildren } from 'react';
import { vi } from 'vitest';
import { HostPartyRuntimeControlsResolver } from '../../application/game/party/host/services/host-party-runtime-controls-resolver';
import { type PartyJourney, PartyJourneyStatus } from '../../application/game/party/shared/ports/party-journey';
import { PartyIdentifier } from '../../application/game/party/shared/services/identifiers/party-identifier';
import { PartyPinIdentifier } from '../../application/game/party/shared/services/identifiers/party-pin-identifier';
import { StageIdentifier } from '../../application/game/party/shared/services/identifiers/stage-identifier';
import { PlayerRuntimeNoticeMessageResolver } from '../../presentation/game/party/player/screens/components/player-runtime-notice-message-resolver';
import { GuestPartyEntryDraftFactory } from '../../presentation/game/party/player/screens/guest-party-entry-draft-factory';
import { PartyProvider } from '../../presentation/game/party/shared/contexts/party-context';
import {
  type PartyDependencies,
  providePartyDependencies,
} from '../../presentation/game/party/shared/contexts/party-dependencies-context';
import { PartyLobbyRuntimeRedirectResolver } from '../../presentation/game/party/shared/screens/party-lobby-runtime-redirect-resolver';
import { type AuthContextValue, AuthProvider } from '../../presentation/identity/contexts/auth-context';
import { PresentationRoutingProvider } from '../../presentation/shared/routing/router';
import { PresentationToastProvider } from '../../presentation/shared/ui/feedback/presentation-toast';
import { AuthContextMockFactory } from '../mocks/auth-context-mock-factory';
import { RoutingMockFactory } from '../mocks/routing-mock-factory';
import { PartyFixtureFactory } from './party-fixture-factory';

export class PartyJourneyFixtureFactory {
  create(
    options: {
      readonly journey?: Partial<PartyJourney>;
      readonly auth?: AuthContextValue;
      readonly pinRoute?: boolean;
    } = {},
  ) {
    const fixtures = new PartyFixtureFactory();
    const party = fixtures.createPartyObservation();
    const journey: PartyJourney = {
      party,
      status: PartyJourneyStatus.OBSERVING,
      canReload: true,
      errorMessage: null,
      commandErrorMessage: null,
      pendingCommand: null,
      uncertain: false,
      notice: null,
      consumeNotice: vi.fn(),
      controllerGeneration: 1,
      join: vi.fn(),
      open: vi.fn(),
      close: vi.fn(),
      retryConnection: vi.fn(),
      retryCommand: vi.fn(),
      send: vi.fn().mockResolvedValue(undefined),
      renewMedia: vi.fn().mockRejectedValue(new Error('Unavailable media')),
      ...options.journey,
    };
    const auth = options.auth ?? new AuthContextMockFactory().createAuthenticatedValue();
    const route = new RoutingMockFactory().createRoutingPort({
      params: options.pinRoute ? { pin: party.pin } : { partyId: journey.party?.partyId ?? party.partyId },
      pathname: options.pinRoute ? `/join/${party.pin}` : `/party/${journey.party?.partyId ?? party.partyId}`,
    });
    const dependencies: PartyDependencies = {
      partyIdentifier: new PartyIdentifier(),
      partyPinIdentifier: new PartyPinIdentifier(),
      stageIdentifier: new StageIdentifier(),
      guestPartyEntryDraftFactory: new GuestPartyEntryDraftFactory({ generateGuestUsername: () => 'Guest' }),
      hostPartyRuntimeControlsResolver: new HostPartyRuntimeControlsResolver(),
      partyLobbyRuntimeRedirectResolver: new PartyLobbyRuntimeRedirectResolver(),
      playerRuntimeNoticeMessageResolver: new PlayerRuntimeNoticeMessageResolver(),
      privatePartyPasswordGeneratorPort: { generatePrivatePartyPassword: () => 'synthetic-password' },
      partyManagementPort: {
        createParty: vi.fn().mockResolvedValue(fixtures.createParty()),
        listParties: vi.fn().mockResolvedValue([]),
      },
    };
    const wrapper = ({ children }: PropsWithChildren) => (
      <PresentationToastProvider>
        <PresentationRoutingProvider value={route}>
          <AuthProvider value={auth}>
            <PartyProvider value={journey}>{providePartyDependencies(children, dependencies)}</PartyProvider>
          </AuthProvider>
        </PresentationRoutingProvider>
      </PresentationToastProvider>
    );
    return { journey, auth, dependencies, route, wrapper };
  }
}
