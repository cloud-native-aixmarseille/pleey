import { Module } from '@nestjs/common';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import {
  GameCatalogPort,
  GameIdentifier,
  GamePermissionsReaderProvider,
  GameTypeIdentifier,
  GameTypeParser,
  ListProjectGamesUseCase,
} from '@pleey/backend-games/application';
import { PrismaGameCatalogAdapter } from '@pleey/backend-games/infrastructure';
import { GuestIdentifier, UserIdentifier } from '@pleey/backend-identity/application';
import { AUTH_JWT_SECRET } from '@pleey/backend-identity/infrastructure';
import {
  AdvanceStageUseCase,
  BroadcastPartyObservationUseCase,
  ChoiceSubmissionPartyActionPolicy,
  CreatePartyUseCase,
  EndPartyUseCase,
  GamePermissionResolver,
  GameTypePartyActionPolicyRegistryPort,
  HostPartyObservationReaderPort,
  HostPartyRuntimeControlPort,
  HostPartyRuntimeStageReferenceResolver,
  JoinPartyUseCase,
  KickPartyPlayerUseCase,
  LeavePartyUseCase,
  ListPartiesUseCase,
  LoadPartyObservationSnapshotUseCase,
  PartyActionIdentifier,
  PartyGameTypeReaderPort,
  PartyIdentifier,
  PartyManagementPort,
  PartyObservationAccessService,
  PartyObservationBroadcasterPort,
  PartyPinIdentifier,
  PartyStageCatalogPort,
  PartyStageConfigurationPort,
  PartyStageIdentifier,
  PausePartyUseCase,
  PlayerPartyActionRuntimePort,
  PlayerPartyObservationReaderPort,
  PlayerPartyRuntimePort,
  PredictionPartyActionPolicy,
  QuizPartyActionPolicy,
  RestartStageUseCase,
  ResumePartyUseCase,
  RevealStageResultUseCase,
  RewindPartyUseCase,
  RewindStageUseCase,
  StartPartyUseCase,
  SubmitPartyActionUseCase,
} from '@pleey/backend-parties/application';
import {
  GamePermissionPolicy,
  HostPartyLifecyclePolicy,
  PartyGuestCredentialPort,
  PartyObservationPolicy,
  PartyPlayerSessionRegistry,
  PartyPlayerSessionRegistryProvider,
  PartyRuntimeContextProjectionService,
  PartySettingsResolver,
} from '@pleey/backend-parties/domain';
import {
  GAME_TYPE_PARTY_ACTION_POLICIES,
  GAME_TYPE_PARTY_STAGE_CATALOG_PROVIDERS,
  GAME_TYPE_PARTY_STAGE_CONFIGURATION_PROVIDERS,
  GameTypePartyActionPolicyRegistry,
  GameTypePartyStageCatalogProviderRegistry,
  GameTypePartyStageConfigurationProviderRegistry,
  JwtPartyGuestCredential,
  PARTY_GUEST_JWT_SECRET,
  PredictionPartyStageCatalogEntryResolver,
  PredictionPartyStageConfigurationResolver,
  PrismaHostPartyObservationReader,
  PrismaHostPartyRuntimeControlAdapter,
  PrismaPartyGameTypeReader,
  PrismaPartyManagementAdapter,
  PrismaPartyPlayerRemovalService,
  PrismaPartyReadModelMapper,
  PrismaPartyStageCatalogAdapter,
  PrismaPartyStageConfigurationAdapter,
  PrismaPlayerPartyActionRuntimeAdapter,
  PrismaPlayerPartyObservationReader,
  PrismaPlayerPartyRuntimeAdapter,
  QuizPartyStageCatalogEntryResolver,
  QuizPartyStageConfigurationResolver,
} from '@pleey/backend-parties/infrastructure';
import {
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  ProjectIdentifier,
} from '@pleey/backend-workspaces/application';
import { OrganizationMemberRepositoryProvider, ProjectRepositoryProvider } from '@pleey/backend-workspaces/domain';
import { PrismaOrganizationMemberRepository, PrismaProjectRepository } from '@pleey/backend-workspaces/infrastructure';
import { GameType } from '@pleey/domain/game';
import { GameManagementResolver } from '../../../presentation/game/management/graphql/game-management-resolver.js';
import { PartyManagementResolver } from '../../../presentation/game/party/graphql/party-management-resolver.js';
import { PartyObserverGateway } from '../../../presentation/game/party/realtime/party-observer-gateway.js';
import { HostPartyObservationMessageMapper } from '../../../presentation/game/party/realtime/services/host-party-observation-message-mapper.js';
import { PartyObservationAudienceResolver } from '../../../presentation/game/party/realtime/services/party-observation-audience-resolver.js';
import { PartyObservationMediaAccessService } from '../../../presentation/game/party/realtime/services/party-observation-media-access.service.js';
import { PlayerPartyObservationMessageMapper } from '../../../presentation/game/party/realtime/services/player-party-observation-message-mapper.js';
import { SocketPartyObservationBroadcaster } from '../../../presentation/game/party/realtime/services/socket-party-observation-broadcaster.js';
import { GameErrorTranslationService } from '../../../presentation/game/shared/error-handling/game-error-translation.service.js';
import { ERROR_CODE_TRANSLATORS } from '../../../presentation/shared/error-handling/error-code-translators.token.js';
import { ErrorTranslationService } from '../../../presentation/shared/error-handling/error-translation-service.js';
import { I18nWsExceptionFilter } from '../../../presentation/shared/error-handling/i18n-ws-exception-filter.js';
import { DatabaseModule } from '../database/database-module.js';
import { IdentityModule } from '../identity/identity-module.js';
import { MediaModule } from '../media/media-module.js';
import { OrganizationAccessModule } from '../organization/organization-access-module.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';
import { ThemeModule } from '../theme/theme-module.js';

@Module({
  imports: [OrganizationAccessModule, ThemeModule, DatabaseModule, IdentityModule, SharedServicesModule, MediaModule],
  providers: [
    { provide: PARTY_GUEST_JWT_SECRET, useExisting: AUTH_JWT_SECRET },
    PartyObservationPolicy,
    PartyObservationAccessService,
    { provide: PartyGuestCredentialPort, useClass: JwtPartyGuestCredential },
    PrismaGameCatalogAdapter,
    PrismaPlayerPartyActionRuntimeAdapter,
    PrismaPlayerPartyRuntimeAdapter,
    PrismaPartyPlayerRemovalService,
    PrismaPartyManagementAdapter,
    PrismaPartyReadModelMapper,
    PrismaPartySettingsMapper,
    PrismaHostPartyObservationReader,
    PrismaPartyGameTypeReader,
    PrismaHostPartyRuntimeControlAdapter,
    PrismaPlayerPartyObservationReader,
    PrismaPartyStageCatalogAdapter,
    PrismaPartyStageConfigurationAdapter,
    GameTypePartyActionPolicyRegistry,
    GameTypePartyStageCatalogProviderRegistry,
    GameTypePartyStageConfigurationProviderRegistry,
    PredictionPartyStageCatalogEntryResolver,
    PredictionPartyStageConfigurationResolver,
    PrismaOrganizationMemberRepository,
    PrismaProjectRepository,
    QuizPartyStageCatalogEntryResolver,
    QuizPartyStageConfigurationResolver,
    HostPartyRuntimeStageReferenceResolver,
    PartySettingsResolver,
    HostPartyLifecyclePolicy,
    PartyRuntimeContextProjectionService,
    ChoiceSubmissionPartyActionPolicy,
    QuizPartyActionPolicy,
    PredictionPartyActionPolicy,
    {
      provide: PartyPlayerSessionRegistryProvider,
      useFactory: () => new PartyPlayerSessionRegistry(),
    },
    {
      provide: GAME_TYPE_PARTY_ACTION_POLICIES,
      useFactory: (
        predictionPartyActionPolicy: PredictionPartyActionPolicy,
        quizPartyActionPolicy: QuizPartyActionPolicy,
      ) => [
        {
          gameType: GameType.Prediction,
          provider: predictionPartyActionPolicy,
        },
        {
          gameType: GameType.Quiz,
          provider: quizPartyActionPolicy,
        },
      ],
      inject: [PredictionPartyActionPolicy, QuizPartyActionPolicy],
    },
    {
      provide: GAME_TYPE_PARTY_STAGE_CONFIGURATION_PROVIDERS,
      useFactory: (
        predictionPartyStageConfigurationResolver: PredictionPartyStageConfigurationResolver,
        quizPartyStageConfigurationResolver: QuizPartyStageConfigurationResolver,
      ) => [
        {
          gameType: GameType.Prediction,
          provider: predictionPartyStageConfigurationResolver,
        },
        {
          gameType: GameType.Quiz,
          provider: quizPartyStageConfigurationResolver,
        },
      ],
      inject: [PredictionPartyStageConfigurationResolver, QuizPartyStageConfigurationResolver],
    },
    {
      provide: GAME_TYPE_PARTY_STAGE_CATALOG_PROVIDERS,
      useFactory: (
        predictionPartyStageCatalogEntryResolver: PredictionPartyStageCatalogEntryResolver,
        quizPartyStageCatalogEntryResolver: QuizPartyStageCatalogEntryResolver,
      ) => [
        {
          gameType: GameType.Prediction,
          provider: predictionPartyStageCatalogEntryResolver,
        },
        {
          gameType: GameType.Quiz,
          provider: quizPartyStageCatalogEntryResolver,
        },
      ],
      inject: [PredictionPartyStageCatalogEntryResolver, QuizPartyStageCatalogEntryResolver],
    },
    StartPartyUseCase,
    AdvanceStageUseCase,
    RestartStageUseCase,
    RewindStageUseCase,
    RewindPartyUseCase,
    PausePartyUseCase,
    ResumePartyUseCase,
    RevealStageResultUseCase,
    EndPartyUseCase,
    KickPartyPlayerUseCase,
    JoinPartyUseCase,
    LeavePartyUseCase,
    SubmitPartyActionUseCase,
    PartyActionIdentifier,
    PartyIdentifier,
    PartyPinIdentifier,
    PartyStageIdentifier,
    CreatePartyUseCase,
    GameIdentifier,
    GameErrorTranslationService,
    GameTypeIdentifier,
    GameTypeParser,
    GuestIdentifier,
    GamePermissionPolicy,
    GamePermissionResolver,
    { provide: GamePermissionsReaderProvider, useExisting: GamePermissionResolver },
    ListProjectGamesUseCase,
    ListPartiesUseCase,
    LoadPartyObservationSnapshotUseCase,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    BroadcastPartyObservationUseCase,
    ProjectIdentifier,
    GameManagementResolver,
    PartyManagementResolver,
    PartyObserverGateway,
    HostPartyObservationMessageMapper,
    PartyObservationAudienceResolver,
    PartyObservationMediaAccessService,
    PlayerPartyObservationMessageMapper,
    SocketPartyObservationBroadcaster,
    UserIdentifier,
    ErrorTranslationService,
    I18nWsExceptionFilter,
    {
      provide: ERROR_CODE_TRANSLATORS,
      useFactory: (gameErrorTranslationService: GameErrorTranslationService) => [gameErrorTranslationService],
      inject: [GameErrorTranslationService],
    },
    {
      provide: GameCatalogPort,
      useExisting: PrismaGameCatalogAdapter,
    },
    {
      provide: PlayerPartyRuntimePort,
      useExisting: PrismaPlayerPartyRuntimeAdapter,
    },
    {
      provide: PlayerPartyActionRuntimePort,
      useExisting: PrismaPlayerPartyActionRuntimeAdapter,
    },
    {
      provide: PartyManagementPort,
      useExisting: PrismaPartyManagementAdapter,
    },
    {
      provide: HostPartyObservationReaderPort,
      useExisting: PrismaHostPartyObservationReader,
    },
    {
      provide: HostPartyRuntimeControlPort,
      useExisting: PrismaHostPartyRuntimeControlAdapter,
    },
    {
      provide: PlayerPartyObservationReaderPort,
      useExisting: PrismaPlayerPartyObservationReader,
    },
    {
      provide: PartyGameTypeReaderPort,
      useExisting: PrismaPartyGameTypeReader,
    },
    {
      provide: PartyStageConfigurationPort,
      useExisting: PrismaPartyStageConfigurationAdapter,
    },
    {
      provide: PartyStageCatalogPort,
      useExisting: PrismaPartyStageCatalogAdapter,
    },
    {
      provide: GameTypePartyActionPolicyRegistryPort,
      useExisting: GameTypePartyActionPolicyRegistry,
    },
    {
      provide: PartyObservationBroadcasterPort,
      useExisting: SocketPartyObservationBroadcaster,
    },
    {
      provide: OrganizationMemberRepositoryProvider,
      useExisting: PrismaOrganizationMemberRepository,
    },
    {
      provide: ProjectRepositoryProvider,
      useExisting: PrismaProjectRepository,
    },
  ],
  exports: [
    GameCatalogPort,
    HostPartyObservationReaderPort,
    PlayerPartyObservationReaderPort,
    PartyManagementPort,
    CreatePartyUseCase,
    GamePermissionResolver,
    { provide: GamePermissionsReaderProvider, useExisting: GamePermissionResolver },
    JoinPartyUseCase,
    LeavePartyUseCase,
    ListProjectGamesUseCase,
    ListPartiesUseCase,
    BroadcastPartyObservationUseCase,
  ],
})
export class GameModule {}
