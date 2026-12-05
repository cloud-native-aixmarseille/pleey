import { Module } from '@nestjs/common';
import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
import {
  GameCatalogPort,
  GameIdentifier,
  GamePermissionsReaderProvider,
  GameTypeIdentifier,
  GameTypeParser,
  ListProjectGamesUseCase,
} from '@pleey/backend-games/application';
import { DrizzleGameCatalogAdapter, lockGameForAuthoring } from '@pleey/backend-games/infrastructure';
import {
  CreatePartyUseCase,
  FindPartyEntryUseCase,
  GamePermissionResolver,
  ListPartiesUseCase,
  PartyEntryReaderProvider,
  PartyIdentifier,
  PartyManagementPort,
  PartyPinIdentifier,
  PartyStageConfigurationPort,
} from '@pleey/backend-parties/application';
import { GamePermissionPolicy, PartySettingsResolver } from '@pleey/backend-parties/domain';
import {
  AuthoredGameLockProvider,
  DrizzlePartyEntryReader,
  DrizzlePartyHistory,
  DrizzlePartyManagement,
  DrizzlePartyStageConfiguration,
  PartySummaryMapper,
} from '@pleey/backend-parties/infrastructure';
import { ProjectIdentifier } from '@pleey/backend-workspaces/application';
import { GameManagementResolver } from '../../../presentation/game/management/graphql/game-management-resolver.js';
import { PartyEntryLimitGuard } from '../../../presentation/game/party/graphql/guards/party-entry-limit-guard.js';
import { PartyEntryResolver } from '../../../presentation/game/party/graphql/party-entry-resolver.js';
import { PartyManagementResolver } from '../../../presentation/game/party/graphql/party-management-resolver.js';
import { IdentityModule } from '../identity/identity-module.js';
import { OrganizationAccessModule } from '../organization/organization-access-module.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';
import { ThemeModule } from '../theme/theme-module.js';

@Module({
  imports: [OrganizationAccessModule, ThemeModule, IdentityModule, SharedServicesModule],
  providers: [
    ProjectIdentifier,
    GameIdentifier,
    GameTypeIdentifier,
    GameTypeParser,
    PartyIdentifier,
    PartyPinIdentifier,
    PartySummaryMapper,
    DatabasePartySettingsMapper,
    GamePermissionPolicy,
    GamePermissionResolver,
    PartySettingsResolver,
    DrizzleGameCatalogAdapter,
    { provide: GameCatalogPort, useExisting: DrizzleGameCatalogAdapter },
    DrizzlePartyEntryReader,
    DrizzlePartyHistory,
    DrizzlePartyManagement,
    { provide: AuthoredGameLockProvider, useValue: lockGameForAuthoring },
    { provide: PartyManagementPort, useExisting: DrizzlePartyManagement },
    PartyEntryResolver,
    PartyEntryLimitGuard,
    FindPartyEntryUseCase,
    { provide: PartyEntryReaderProvider, useExisting: DrizzlePartyEntryReader },
    DrizzlePartyStageConfiguration,
    { provide: PartyStageConfigurationPort, useExisting: DrizzlePartyStageConfiguration },
    { provide: GamePermissionsReaderProvider, useExisting: GamePermissionResolver },
    CreatePartyUseCase,
    ListPartiesUseCase,
    ListProjectGamesUseCase,
    GameManagementResolver,
    PartyManagementResolver,
  ],
  exports: [
    GameCatalogPort,
    PartyManagementPort,
    GamePermissionResolver,
    GamePermissionsReaderProvider,
    CreatePartyUseCase,
    ListPartiesUseCase,
    ListProjectGamesUseCase,
  ],
})
export class GameModule {}
