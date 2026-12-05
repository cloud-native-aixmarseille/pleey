import { Module } from '@nestjs/common';
import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
import {
  CreatePredictionPromptUseCase,
  CreatePredictionUseCase,
  DeletePredictionPromptUseCase,
  DeletePredictionUseCase,
  GameIdentifier,
  GameTypeIdentifier,
  GetPredictionUseCase,
  ListPredictionPromptsUseCase,
  PredictionPromptIdentifier,
  PredictionSelectableOptionIdentifier,
  UpdatePredictionPromptUseCase,
  UpdatePredictionUseCase,
} from '@pleey/backend-games/application';
import {
  PredictionManagementRepositoryProvider,
  PredictionPromptRepositoryProvider,
  SelectableOptionPolicy,
} from '@pleey/backend-games/domain';
import {
  DrizzlePredictionManagementRepository,
  DrizzlePredictionPromptRepository,
  SelectableOptionMapper,
} from '@pleey/backend-games/infrastructure';
import { ThemeIdentifier } from '@pleey/backend-themes/application';
import {
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  ProjectIdentifier,
} from '@pleey/backend-workspaces/application';
import { OrganizationMemberRepositoryProvider, ProjectRepositoryProvider } from '@pleey/backend-workspaces/domain';
import {
  DrizzleOrganizationMemberRepository,
  DrizzleProjectRepository,
} from '@pleey/backend-workspaces/infrastructure';
import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { PredictionManagementResolver } from '../../../../presentation/game/types/prediction/graphql/prediction-management-resolver.js';
import { SelectableOptionInputMapper } from '../../../../presentation/game/types/shared/graphql/selectable-option-input-mapper.js';
import { IdentityModule } from '../../identity/identity-module.js';
import { OrganizationAccessModule } from '../../organization/organization-access-module.js';
import { SharedServicesModule } from '../../shared/shared-services.module.js';

@Module({
  imports: [OrganizationAccessModule, IdentityModule, SharedServicesModule],
  providers: [
    PlayableContentValuePolicy,
    ThemeIdentifier,
    CreatePredictionUseCase,
    UpdatePredictionUseCase,
    DeletePredictionUseCase,
    GetPredictionUseCase,
    CreatePredictionPromptUseCase,
    ListPredictionPromptsUseCase,
    PredictionPromptIdentifier,
    PredictionSelectableOptionIdentifier,
    UpdatePredictionPromptUseCase,
    DeletePredictionPromptUseCase,
    GameIdentifier,
    GameTypeIdentifier,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    PredictionManagementResolver,
    DrizzleOrganizationMemberRepository,
    DatabasePartySettingsMapper,
    DrizzlePredictionManagementRepository,
    DrizzlePredictionPromptRepository,
    DrizzleProjectRepository,
    SelectableOptionMapper,
    ProjectIdentifier,
    SelectableOptionPolicy,
    SelectableOptionInputMapper,
    {
      provide: PredictionManagementRepositoryProvider,
      useExisting: DrizzlePredictionManagementRepository,
    },
    {
      provide: PredictionPromptRepositoryProvider,
      useExisting: DrizzlePredictionPromptRepository,
    },
    {
      provide: OrganizationMemberRepositoryProvider,
      useExisting: DrizzleOrganizationMemberRepository,
    },
    {
      provide: ProjectRepositoryProvider,
      useExisting: DrizzleProjectRepository,
    },
  ],
})
export class PredictionModule {}
