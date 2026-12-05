import { createContext, createElement, type ReactElement, type ReactNode, useContext } from 'react';
import type { PartyHostRuntimeControlsPort } from '../../../../../domains/game/party/host/ports/party-host-runtime-controls.port';
import type { PartyManagementPort } from '../../../../../domains/game/party/host/ports/party-management.port';
import type { PrivatePartyPasswordGeneratorPort } from '../../../../../domains/game/party/shared/ports/private-party-password-generator.port';
import { PresentationRuntimeDependencyProviderRequiredError } from '../../../../../domains/shared/errors/presentation-runtime-dependency-provider-required-error.js';
import { PlayerRuntimeNoticeMessageResolver } from '../../player/screens/components/player-runtime-notice-message-resolver';
import { GuestPartyEntryDraftFactory } from '../../player/screens/guest-party-entry-draft-factory';
import { PartyLobbyRuntimeRedirectResolver } from '../screens/party-lobby-runtime-redirect-resolver';
import type { PartyIdParser, PartyPinParser, PartyStageIdParser } from './party-identifier-parsers';

export interface PartyDependencies {
  readonly guestPartyEntryDraftFactory: GuestPartyEntryDraftFactory;
  readonly hostPartyRuntimeControlsResolver: PartyHostRuntimeControlsPort;
  readonly partyIdentifier: PartyIdParser;
  readonly partyLobbyRuntimeRedirectResolver: PartyLobbyRuntimeRedirectResolver;
  readonly partyManagementPort: PartyManagementPort;
  readonly partyPinIdentifier: PartyPinParser;
  readonly playerRuntimeNoticeMessageResolver: PlayerRuntimeNoticeMessageResolver;
  readonly privatePartyPasswordGeneratorPort: PrivatePartyPasswordGeneratorPort;
  readonly stageIdentifier: PartyStageIdParser;
}

const PartyDependenciesContext = createContext<PartyDependencies | null>(null);

export function providePartyDependencies(children: ReactNode, value: PartyDependencies): ReactElement {
  return createElement(PartyDependenciesContext.Provider, { value }, children);
}

export function usePartyDependencies(): PartyDependencies {
  const dependencies = useContext(PartyDependenciesContext);

  if (!dependencies) {
    throw new PresentationRuntimeDependencyProviderRequiredError({
      consumer: 'usePartyDependencies',
      contextName: 'PartyDependenciesContext',
    });
  }

  return dependencies;
}
