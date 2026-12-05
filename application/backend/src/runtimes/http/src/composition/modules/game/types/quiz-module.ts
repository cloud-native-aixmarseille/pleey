import { Module } from '@nestjs/common';
import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
import {
  CreateQuizFromImportUseCase,
  CreateQuizQuestionUseCase,
  CreateQuizUseCase,
  DeleteQuizQuestionUseCase,
  DeleteQuizUseCase,
  GameIdentifier,
  GameTypeIdentifier,
  GetQuizQuestionMediaAccessUseCase,
  GetQuizUseCase,
  ListQuizQuestionsUseCase,
  playableContentImportProviders,
  QuizImportQuestionMapper,
  QuizQuestionIdentifier,
  QuizQuestionMediaPreparationService,
  QuizSelectableOptionIdentifier,
  UpdateQuizQuestionUseCase,
  UpdateQuizUseCase,
} from '@pleey/backend-games/application';
import {
  QuizManagementRepositoryProvider,
  QuizQuestionMediaPolicy,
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
import { QuizManagementResolver } from '../../../../presentation/game/types/quiz/graphql/quiz-management-resolver.js';
import { QuizQuestionMediaUploadReader } from '../../../../presentation/game/types/quiz/graphql/quiz-question-media-upload-reader.js';
import { PlayableContentUploadReader } from '../../../../presentation/game/types/shared/graphql/playable-content-upload-reader.js';
import { SelectableOptionInputMapper } from '../../../../presentation/game/types/shared/graphql/selectable-option-input-mapper.js';
import { IdentityModule } from '../../identity/identity-module.js';
import { MediaModule } from '../../media/media-module.js';
import { OrganizationAccessModule } from '../../organization/organization-access-module.js';
import { SharedServicesModule } from '../../shared/shared-services.module.js';

@Module({
  imports: [OrganizationAccessModule, IdentityModule, SharedServicesModule, MediaModule],
  providers: [
    ThemeIdentifier,
    CreateQuizUseCase,
    CreateQuizFromImportUseCase,
    UpdateQuizUseCase,
    DeleteQuizUseCase,
    GetQuizUseCase,
    GetQuizQuestionMediaAccessUseCase,
    CreateQuizQuestionUseCase,
    ListQuizQuestionsUseCase,
    QuizImportQuestionMapper,
    QuizQuestionIdentifier,
    QuizSelectableOptionIdentifier,
    UpdateQuizQuestionUseCase,
    DeleteQuizQuestionUseCase,
    GameIdentifier,
    GameTypeIdentifier,
    ...playableContentImportProviders,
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
    QuizQuestionMediaUploadReader,
    QuizQuestionMediaPolicy,
    QuizQuestionMediaPreparationService,
    PlayableContentUploadReader,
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
})
export class QuizModule {}
