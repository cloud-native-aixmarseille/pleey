import { ContainerModule } from 'inversify';
import { HostPartyRuntimeControlsResolver } from '../../../../application/game/party/host/services/host-party-runtime-controls-resolver';
import { CreatePartyUseCase } from '../../../../application/game/party/host/use-cases/create-party-use-case';
import { ListPartiesUseCase } from '../../../../application/game/party/host/use-cases/list-parties-use-case';
import { PartyActionIdentifier } from '../../../../application/game/party/shared/services/identifiers/party-action-identifier';
import { PartyIdentifier } from '../../../../application/game/party/shared/services/identifiers/party-identifier';
import { PartyPinIdentifier } from '../../../../application/game/party/shared/services/identifiers/party-pin-identifier';
import { StageIdentifier } from '../../../../application/game/party/shared/services/identifiers/stage-identifier';
import { PartyRouteService } from '../../../../application/game/party/shared/services/party-route.service';
import { GameTypeParser } from '../../../../application/game/types/shared/services/game-type-parser';
import { ROUTE_FACTORY, type RouteFactory } from '../../../../application/shared/ports/routing.port';
import {
  type PartyHostRuntimeControlsPort,
  PartyHostRuntimeControlsPortToken,
} from '../../../../domains/game/party/host/ports/party-host-runtime-controls.port';
import {
  type PartyManagementPort,
  PartyManagementPortToken,
} from '../../../../domains/game/party/host/ports/party-management.port';
import {
  type GuestUsernameGeneratorPort,
  GuestUsernameGeneratorPortToken,
} from '../../../../domains/game/party/player/ports/guest-username-generator.port';
import { PartyCommandReconciliationPolicy } from '../../../../domains/game/party/services/party-command-reconciliation-policy';
import { PartyConnectionPolicy } from '../../../../domains/game/party/services/party-connection-policy';
import {
  type PrivatePartyPasswordGeneratorPort,
  PrivatePartyPasswordGeneratorPortToken,
} from '../../../../domains/game/party/shared/ports/private-party-password-generator.port';
import { CryptoPrivatePartyPasswordGeneratorAdapter } from '../../../../infrastructure/game/party/crypto-private-party-password-generator.adapter';
import { GraphqlPartyManagementAdapter } from '../../../../infrastructure/game/party/host/graphql-party-management.adapter';
import { ColyseusPartyClient } from '../../../../infrastructure/game/party/native/colyseus-party-client';
import { ColyseusPartyProjection } from '../../../../infrastructure/game/party/native/colyseus-party-projection';
import { UniqueUsernameGuestUsernameGeneratorAdapter } from '../../../../infrastructure/game/party/player/unique-username-guest-username-generator.adapter';
import { PlayerRuntimeNoticeMessageResolver } from '../../../../presentation/game/party/player/screens/components/player-runtime-notice-message-resolver';
import { GuestPartyEntryDraftFactory } from '../../../../presentation/game/party/player/screens/guest-party-entry-draft-factory';
import { PartyRoutesFactory } from '../../../../presentation/game/party/shared/routes/party-routes-factory';
import { PartyLobbyRuntimeRedirectResolver } from '../../../../presentation/game/party/shared/screens/party-lobby-runtime-redirect-resolver';
import { AppProviderFactoryToken } from '../../app-provider-factory';
import { AppPartyProviderFactory } from './app-party-provider-factory';
import { PartyGameTypeRuntimeViewContributorToken } from './party-game-type-runtime-view-contributor';
import { AppPartyGameTypeRuntimeRegistry } from './services/app-party-game-type-runtime-registry';
import { PredictionPartyGameTypeRuntimeView } from './services/prediction-party-game-type-runtime-view';
import { QuizPartyGameTypeRuntimeView } from './services/quiz-party-game-type-runtime-view';

export const partyContainerModule = new ContainerModule(({ bind }) => {
  bind(PartyCommandReconciliationPolicy)
    .toDynamicValue(() => new PartyCommandReconciliationPolicy())
    .inSingletonScope();
  bind(PartyConnectionPolicy)
    .toDynamicValue(() => new PartyConnectionPolicy())
    .inSingletonScope();
  bind(ColyseusPartyClient).toSelf().inSingletonScope();
  bind(ColyseusPartyProjection).toSelf().inSingletonScope();
  bind(AppPartyProviderFactory).toSelf().inSingletonScope();
  bind(AppPartyGameTypeRuntimeRegistry).toSelf().inSingletonScope();
  bind(PartyIdentifier)
    .toDynamicValue(() => new PartyIdentifier())
    .inSingletonScope();
  bind(PartyPinIdentifier)
    .toDynamicValue(() => new PartyPinIdentifier())
    .inSingletonScope();
  bind(PartyActionIdentifier)
    .toDynamicValue(() => new PartyActionIdentifier())
    .inSingletonScope();
  bind(StageIdentifier)
    .toDynamicValue(() => new StageIdentifier())
    .inSingletonScope();
  bind(GameTypeParser)
    .toDynamicValue(() => new GameTypeParser())
    .inSingletonScope();
  bind(GraphqlPartyManagementAdapter).toSelf().inSingletonScope();
  bind(PartyRouteService).toSelf().inSingletonScope();
  bind(PartyRoutesFactory).toSelf().inSingletonScope();
  bind(UniqueUsernameGuestUsernameGeneratorAdapter).toSelf().inSingletonScope();
  bind(CryptoPrivatePartyPasswordGeneratorAdapter).toSelf().inSingletonScope();
  bind(GuestPartyEntryDraftFactory).toSelf().inSingletonScope();
  bind(PlayerRuntimeNoticeMessageResolver).toSelf().inSingletonScope();
  bind(PredictionPartyGameTypeRuntimeView).toSelf().inSingletonScope();
  bind(QuizPartyGameTypeRuntimeView).toSelf().inSingletonScope();
  bind(HostPartyRuntimeControlsResolver).toSelf().inSingletonScope();
  bind(PartyLobbyRuntimeRedirectResolver).toSelf().inSingletonScope();
  bind(ListPartiesUseCase).toSelf().inSingletonScope();
  bind(CreatePartyUseCase).toSelf().inSingletonScope();
  bind(PartyGameTypeRuntimeViewContributorToken).toService(PredictionPartyGameTypeRuntimeView);
  bind(PartyGameTypeRuntimeViewContributorToken).toService(QuizPartyGameTypeRuntimeView);

  bind<PartyHostRuntimeControlsPort>(PartyHostRuntimeControlsPortToken).toService(HostPartyRuntimeControlsResolver);
  bind<GuestUsernameGeneratorPort>(GuestUsernameGeneratorPortToken).toService(
    UniqueUsernameGuestUsernameGeneratorAdapter,
  );
  bind<PrivatePartyPasswordGeneratorPort>(PrivatePartyPasswordGeneratorPortToken).toService(
    CryptoPrivatePartyPasswordGeneratorAdapter,
  );
  bind<PartyManagementPort>(PartyManagementPortToken).toService(GraphqlPartyManagementAdapter);
  bind(AppProviderFactoryToken).toService(AppPartyProviderFactory);
  bind<RouteFactory>(ROUTE_FACTORY).toService(PartyRoutesFactory);
});
