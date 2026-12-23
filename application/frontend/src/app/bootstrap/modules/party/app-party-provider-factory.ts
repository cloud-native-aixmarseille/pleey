import { PartyStatus } from '@pleey/domain/party';
import { inject, injectable } from 'inversify';
import { createElement, type PropsWithChildren, type ReactNode, useEffect, useEffectEvent } from 'react';
import { PartyJourneyStatus } from '../../../../application/game/party/shared/ports/party-journey';
import { PartyIdentifier } from '../../../../application/game/party/shared/services/identifiers/party-identifier';
import { PartyPinIdentifier } from '../../../../application/game/party/shared/services/identifiers/party-pin-identifier';
import { StageIdentifier } from '../../../../application/game/party/shared/services/identifiers/stage-identifier';
import {
  type PartyHostRuntimeControlsPort,
  PartyHostRuntimeControlsPortToken,
} from '../../../../domains/game/party/host/ports/party-host-runtime-controls.port';
import {
  type PartyManagementPort,
  PartyManagementPortToken,
} from '../../../../domains/game/party/host/ports/party-management.port';
import { PartyCommandReconciliationPolicy } from '../../../../domains/game/party/services/party-command-reconciliation-policy';
import { PartyConnectionPolicy } from '../../../../domains/game/party/services/party-connection-policy';
import {
  type PrivatePartyPasswordGeneratorPort,
  PrivatePartyPasswordGeneratorPortToken,
} from '../../../../domains/game/party/shared/ports/private-party-password-generator.port';
import { IdentitySessionStatus } from '../../../../domains/identity/entities/identity-session-status';
import { ColyseusPartyClient } from '../../../../infrastructure/game/party/native/colyseus-party-client';
import { ColyseusPartyProjection } from '../../../../infrastructure/game/party/native/colyseus-party-projection';
import { useColyseusParty } from '../../../../infrastructure/game/party/native/use-colyseus-party';
import { PlayerRuntimeNoticeMessageResolver } from '../../../../presentation/game/party/player/screens/components/player-runtime-notice-message-resolver';
import { GuestPartyEntryDraftFactory } from '../../../../presentation/game/party/player/screens/guest-party-entry-draft-factory';
import { PartyProvider } from '../../../../presentation/game/party/shared/contexts/party-context';
import {
  type PartyDependencies,
  providePartyDependencies,
} from '../../../../presentation/game/party/shared/contexts/party-dependencies-context';
import { PartyGameTypeRuntimeRegistryProvider } from '../../../../presentation/game/party/shared/contexts/party-game-type-runtime-registry-context';
import { PartyLobbyRuntimeRedirectResolver } from '../../../../presentation/game/party/shared/screens/party-lobby-runtime-redirect-resolver';
import { useAuth } from '../../../../presentation/identity/contexts/auth-context';
import { usePresentationPathname } from '../../../../presentation/shared/routing/router';
import { AppProviderOrder, BaseAppProviderFactory } from '../../app-provider-factory';
import { AppPartyGameTypeRuntimeRegistry } from './services/app-party-game-type-runtime-registry';

function AppPartyProvider({
  children,
  dependencies,
  client,
  projection,
  connectionPolicy,
  commandPolicy,
  runtimeRegistry,
}: PropsWithChildren<{
  readonly dependencies: PartyDependencies;
  readonly client: ColyseusPartyClient;
  readonly projection: ColyseusPartyProjection;
  readonly connectionPolicy: PartyConnectionPolicy;
  readonly commandPolicy: PartyCommandReconciliationPolicy;
  readonly runtimeRegistry: AppPartyGameTypeRuntimeRegistry;
}>) {
  const { identity, sessionStatus, checkSession } = useAuth();
  const pathname = usePresentationPathname();
  const journey = useColyseusParty({
    client,
    projection,
    connectionPolicy,
    commandPolicy,
    identitySessionId: identity?.sessionId ?? null,
    identityAvailable: sessionStatus === IdentitySessionStatus.AVAILABLE,
    identityChecked:
      sessionStatus === IdentitySessionStatus.AVAILABLE || sessionStatus === IdentitySessionStatus.ABSENT,
  });
  const partyId = dependencies.partyIdentifier.parseOrNull(/^\/party\/([^/]+)(?:\/|$)/.exec(pathname)?.[1]);
  const withinJourney = partyId !== null || pathname.startsWith('/join/');
  const open = useEffectEvent(() => {
    if (partyId) journey.open(partyId);
    else if (!withinJourney) journey.close();
  });
  useEffect(() => {
    if (sessionStatus !== IdentitySessionStatus.CHECKING) open();
  }, [partyId, withinJourney, sessionStatus === IdentitySessionStatus.CHECKING, identity?.sessionId]);
  const activeJourney = withinJourney && journey.party !== null && journey.party.status !== PartyStatus.ENDED;
  const revalidate = useEffectEvent(() => {
    if (withinJourney && document.visibilityState === 'visible')
      void checkSession()
        .then(() => {
          // Retry the durable attachment after a connectivity/foreground change; the SDK owns transport backoff.
          if (journey.status === PartyJourneyStatus.UNAVAILABLE) journey.retryConnection();
        })
        .catch(() => {});
  });
  useEffect(() => {
    if (!activeJourney) return;
    const interval = window.setInterval(revalidate, 60_000);
    return () => window.clearInterval(interval);
  }, [activeJourney]);
  useEffect(() => {
    // Native Better Auth handles focus. Online/visibility cover return from suspended mobile journeys.
    window.addEventListener('online', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    return () => {
      window.removeEventListener('online', revalidate);
      document.removeEventListener('visibilitychange', revalidate);
    };
  }, []);
  return createElement(
    PartyGameTypeRuntimeRegistryProvider,
    { value: runtimeRegistry },
    providePartyDependencies(createElement(PartyProvider, { value: journey }, children), dependencies),
  );
}

@injectable()
export class AppPartyProviderFactory extends BaseAppProviderFactory {
  readonly order = AppProviderOrder.PARTY;
  constructor(
    @inject(GuestPartyEntryDraftFactory) private readonly guestPartyEntryDraftFactory: GuestPartyEntryDraftFactory,
    @inject(PartyIdentifier) private readonly partyIdentifier: PartyIdentifier,
    @inject(PartyHostRuntimeControlsPortToken)
    private readonly hostPartyRuntimeControlsResolver: PartyHostRuntimeControlsPort,
    @inject(PartyManagementPortToken) private readonly partyManagementPort: PartyManagementPort,
    @inject(PartyLobbyRuntimeRedirectResolver)
    private readonly partyLobbyRuntimeRedirectResolver: PartyLobbyRuntimeRedirectResolver,
    @inject(PartyPinIdentifier) private readonly partyPinIdentifier: PartyPinIdentifier,
    @inject(PlayerRuntimeNoticeMessageResolver)
    private readonly playerRuntimeNoticeMessageResolver: PlayerRuntimeNoticeMessageResolver,
    @inject(PrivatePartyPasswordGeneratorPortToken)
    private readonly privatePartyPasswordGeneratorPort: PrivatePartyPasswordGeneratorPort,
    @inject(StageIdentifier) private readonly stageIdentifier: StageIdentifier,
    @inject(AppPartyGameTypeRuntimeRegistry) private readonly runtimeRegistry: AppPartyGameTypeRuntimeRegistry,
    @inject(ColyseusPartyClient) private readonly client: ColyseusPartyClient,
    @inject(ColyseusPartyProjection) private readonly projection: ColyseusPartyProjection,
    @inject(PartyConnectionPolicy) private readonly connectionPolicy: PartyConnectionPolicy,
    @inject(PartyCommandReconciliationPolicy) private readonly commandPolicy: PartyCommandReconciliationPolicy,
  ) {
    super();
  }
  protected create(children: ReactNode): ReactNode {
    const dependencies: PartyDependencies = {
      guestPartyEntryDraftFactory: this.guestPartyEntryDraftFactory,
      hostPartyRuntimeControlsResolver: this.hostPartyRuntimeControlsResolver,
      partyIdentifier: this.partyIdentifier,
      partyManagementPort: this.partyManagementPort,
      partyLobbyRuntimeRedirectResolver: this.partyLobbyRuntimeRedirectResolver,
      partyPinIdentifier: this.partyPinIdentifier,
      playerRuntimeNoticeMessageResolver: this.playerRuntimeNoticeMessageResolver,
      privatePartyPasswordGeneratorPort: this.privatePartyPasswordGeneratorPort,
      stageIdentifier: this.stageIdentifier,
    };
    return createElement(
      AppPartyProvider,
      {
        dependencies,
        client: this.client,
        projection: this.projection,
        runtimeRegistry: this.runtimeRegistry,
        connectionPolicy: this.connectionPolicy,
        commandPolicy: this.commandPolicy,
      },
      children,
    );
  }
}
