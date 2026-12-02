import { Module } from '@nestjs/common';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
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
  PrismaQuizManagementRepository,
  PrismaQuizQuestionRepository,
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
import { QuizManagementResolver } from '../../../../presentation/game/types/quiz/graphql/quiz-management-resolver.js';
import { QuizQuestionMediaUploadReader } from '../../../../presentation/game/types/quiz/graphql/quiz-question-media-upload-reader.js';
import { PlayableContentUploadReader } from '../../../../presentation/game/types/shared/graphql/playable-content-upload-reader.js';
import { SelectableOptionInputMapper } from '../../../../presentation/game/types/shared/graphql/selectable-option-input-mapper.js';
import { DatabaseModule } from '../../database/database-module.js';
import { IdentityModule } from '../../identity/identity-module.js';
import { MediaModule } from '../../media/media-module.js';
import { OrganizationAccessModule } from '../../organization/organization-access-module.js';
import { SharedServicesModule } from '../../shared/shared-services.module.js';

@Module({
  imports: [OrganizationAccessModule, DatabaseModule, IdentityModule, SharedServicesModule, MediaModule],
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
    PrismaOrganizationMemberRepository,
    PrismaPartySettingsMapper,
    PrismaProjectRepository,
    PrismaQuizManagementRepository,
    PrismaQuizQuestionRepository,
    PrismaSelectableOptionMapper,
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
      useExisting: PrismaQuizManagementRepository,
    },
    {
      provide: QuizQuestionRepositoryProvider,
      useExisting: PrismaQuizQuestionRepository,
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
export class QuizModule {}
