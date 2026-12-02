import { Module } from '@nestjs/common';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import {
  CreatePredictionFromImportUseCase,
  CreatePredictionPromptUseCase,
  CreatePredictionUseCase,
  DeletePredictionPromptUseCase,
  DeletePredictionUseCase,
  GameIdentifier,
  GameTypeIdentifier,
  GetPredictionUseCase,
  ListPredictionPromptsUseCase,
  PredictionImportPromptMapper,
  PredictionPromptIdentifier,
  PredictionSelectableOptionIdentifier,
  playableContentImportProviders,
  UpdatePredictionPromptUseCase,
  UpdatePredictionUseCase,
} from '@pleey/backend-games/application';
import {
  PredictionManagementRepositoryProvider,
  PredictionPromptRepositoryProvider,
  SelectableOptionPolicy,
} from '@pleey/backend-games/domain';
import {
  PrismaPredictionManagementRepository,
  PrismaPredictionPromptRepository,
  PrismaSelectableOptionMapper,
} from '@pleey/backend-games/infrastructure';
import { ThemeIdentifier } from '@pleey/backend-themes/application';
import {
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  ProjectIdentifier,
} from '@pleey/backend-workspaces/application';
import { OrganizationMemberRepositoryProvider, ProjectRepositoryProvider } from '@pleey/backend-workspaces/domain';
import { PrismaOrganizationMemberRepository, PrismaProjectRepository } from '@pleey/backend-workspaces/infrastructure';
import { PredictionManagementResolver } from '../../../../presentation/game/types/prediction/graphql/prediction-management-resolver.js';
import { PlayableContentUploadReader } from '../../../../presentation/game/types/shared/graphql/playable-content-upload-reader.js';
import { SelectableOptionInputMapper } from '../../../../presentation/game/types/shared/graphql/selectable-option-input-mapper.js';
import { DatabaseModule } from '../../database/database-module.js';
import { IdentityModule } from '../../identity/identity-module.js';
import { OrganizationAccessModule } from '../../organization/organization-access-module.js';
import { SharedServicesModule } from '../../shared/shared-services.module.js';

@Module({
  imports: [OrganizationAccessModule, DatabaseModule, IdentityModule, SharedServicesModule],
  providers: [
    ThemeIdentifier,
    CreatePredictionUseCase,
    CreatePredictionFromImportUseCase,
    UpdatePredictionUseCase,
    DeletePredictionUseCase,
    GetPredictionUseCase,
    CreatePredictionPromptUseCase,
    ListPredictionPromptsUseCase,
    PredictionImportPromptMapper,
    PredictionPromptIdentifier,
    PredictionSelectableOptionIdentifier,
    UpdatePredictionPromptUseCase,
    DeletePredictionPromptUseCase,
    GameIdentifier,
    GameTypeIdentifier,
    ...playableContentImportProviders,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    PredictionManagementResolver,
    PrismaOrganizationMemberRepository,
    PrismaPartySettingsMapper,
    PrismaPredictionManagementRepository,
    PrismaPredictionPromptRepository,
    PrismaProjectRepository,
    PrismaSelectableOptionMapper,
    ProjectIdentifier,
    SelectableOptionPolicy,
    SelectableOptionInputMapper,
    PlayableContentUploadReader,
    {
      provide: PredictionManagementRepositoryProvider,
      useExisting: PrismaPredictionManagementRepository,
    },
    {
      provide: PredictionPromptRepositoryProvider,
      useExisting: PrismaPredictionPromptRepository,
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
})
export class PredictionModule {}
