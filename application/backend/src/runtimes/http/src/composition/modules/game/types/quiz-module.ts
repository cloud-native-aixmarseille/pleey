import { Module } from '@nestjs/common';
import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
import {
  CreateQuizQuestionUseCase,
  CreateQuizUseCase,
  DeleteQuizQuestionUseCase,
  DeleteQuizUseCase,
  GameIdentifier,
  GameTypeIdentifier,
  GetQuizQuestionMediaAccessUseCase,
  GetQuizUseCase,
  ListQuizQuestionsUseCase,
  QuizQuestionIdentifier,
  QuizSelectableOptionIdentifier,
  UpdateQuizQuestionUseCase,
  UpdateQuizUseCase,
} from '@pleey/backend-games/application';
import {
  QuizManagementRepositoryProvider,
  QuizQuestionRepositoryProvider,
  SelectableOptionPolicy,
} from '@pleey/backend-games/domain';
import {
  DrizzleQuizManagementRepository,
  DrizzleQuizQuestionRepository,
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
import { QuizManagementResolver } from '../../../../presentation/game/types/quiz/graphql/quiz-management-resolver.js';
import { SelectableOptionInputMapper } from '../../../../presentation/game/types/shared/graphql/selectable-option-input-mapper.js';
import { IdentityModule } from '../../identity/identity-module.js';
import { MediaModule } from '../../media/media-module.js';
import { OrganizationAccessModule } from '../../organization/organization-access-module.js';
import { SharedServicesModule } from '../../shared/shared-services.module.js';

@Module({
  imports: [OrganizationAccessModule, IdentityModule, SharedServicesModule, MediaModule],
  providers: [
    PlayableContentValuePolicy,
    ThemeIdentifier,
    CreateQuizUseCase,
    UpdateQuizUseCase,
    DeleteQuizUseCase,
    GetQuizUseCase,
    GetQuizQuestionMediaAccessUseCase,
    CreateQuizQuestionUseCase,
    ListQuizQuestionsUseCase,
    QuizQuestionIdentifier,
    QuizSelectableOptionIdentifier,
    UpdateQuizQuestionUseCase,
    DeleteQuizQuestionUseCase,
    GameIdentifier,
    GameTypeIdentifier,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    DrizzleOrganizationMemberRepository,
    DatabasePartySettingsMapper,
    DrizzleProjectRepository,
    DrizzleQuizManagementRepository,
    DrizzleQuizQuestionRepository,
    SelectableOptionMapper,
    ProjectIdentifier,
    QuizManagementResolver,
    SelectableOptionInputMapper,
    SelectableOptionPolicy,
    {
      provide: QuizManagementRepositoryProvider,
      useExisting: DrizzleQuizManagementRepository,
    },
    {
      provide: QuizQuestionRepositoryProvider,
      useExisting: DrizzleQuizQuestionRepository,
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
  exports: [GetQuizQuestionMediaAccessUseCase],
})
export class QuizModule {}
