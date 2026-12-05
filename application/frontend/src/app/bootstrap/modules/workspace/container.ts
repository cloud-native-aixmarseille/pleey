import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { ContainerModule, injectable } from 'inversify';
import { ImportRecoveryService } from '../../../../application/game/imports/import-recovery.service';
import { ImportSubmissionIdentifier } from '../../../../application/game/imports/import-submission-identifier';
import {
  type GameCatalogPort,
  GameCatalogPortToken,
} from '../../../../application/game/management/ports/game-catalog.port';
import { ListProjectGamesUseCase } from '../../../../application/game/management/use-cases/list-project-games-use-case';
import { GameIdentifier } from '../../../../application/game/shared/services/identifiers/game-identifier';
import { PredictionManagementFacade } from '../../../../application/game/types/prediction/facades/prediction-management.facade';
import { PredictionContentImportExampleFactory } from '../../../../application/game/types/prediction/services/prediction-content-import-example-factory';
import { PredictionGameTypeContributor } from '../../../../application/game/types/prediction/services/prediction-game-type-contributor';
import { PredictionPromptIdentifier } from '../../../../application/game/types/prediction/services/prediction-prompt-identifier';
import { QuizManagementFacade } from '../../../../application/game/types/quiz/facades/quiz-management.facade';
import { QuizGameTypeContributor } from '../../../../application/game/types/quiz/services/quiz-game-type-contributor';
import { QuizQuestionIdentifier } from '../../../../application/game/types/quiz/services/quiz-question-identifier';
import { QuizQuestionImportExampleFactory } from '../../../../application/game/types/quiz/services/quiz-question-import-example-factory';
import { GAME_TYPE_CATALOG_GATEWAY } from '../../../../application/game/types/shared/gateways/game-type-catalog.gateway';
import type { GameTypeCatalogFactory } from '../../../../application/game/types/shared/ports/game-type-catalog-factory.port';
import { GameTypeCatalogFactoryToken } from '../../../../application/game/types/shared/ports/game-type-catalog-factory.port';
import {
  type GameTypeContributor,
  GameTypeContributorToken,
} from '../../../../application/game/types/shared/ports/game-type-contributor.port';
import { GameTypeIdentifier } from '../../../../application/game/types/shared/services/game-type-identifier';
import { GameTypeRegistry } from '../../../../application/game/types/shared/services/game-type-registry';
import { PlayableContentImportAcceptedTypesResolver } from '../../../../application/game/types/shared/services/playable-content-import-accepted-types-resolver';
import { MediaProcessingFacade } from '../../../../application/media/facades/media-processing.facade';
import { MediaSubmissionIdentifier } from '../../../../application/media/media-submission-identifier';
import { ROUTE_FACTORY, type RouteFactory } from '../../../../application/shared/ports/routing.port';
import { DashboardHomeActionsFacade } from '../../../../application/workspace/dashboard/facades/dashboard-home-actions.facade';
import { DashboardWorkspaceFacade } from '../../../../application/workspace/dashboard/facades/dashboard-workspace.facade';
import { OrganizationFormFacade } from '../../../../application/workspace/organizations/facades/organization-form.facade';
import { OrganizationManagementFacade } from '../../../../application/workspace/organizations/facades/organization-management.facade';
import { AddOrganizationMemberUseCase } from '../../../../application/workspace/organizations/use-cases/add-organization-member-use-case';
import { CreateOrganizationUseCase } from '../../../../application/workspace/organizations/use-cases/create-organization-use-case';
import { GetOrganizationDashboardUseCase } from '../../../../application/workspace/organizations/use-cases/get-organization-dashboard-use-case';
import { ListMyOrganizationsUseCase } from '../../../../application/workspace/organizations/use-cases/list-my-organizations-use-case';
import { ListOrganizationMembersUseCase } from '../../../../application/workspace/organizations/use-cases/list-organization-members-use-case';
import { RemoveOrganizationMemberUseCase } from '../../../../application/workspace/organizations/use-cases/remove-organization-member-use-case';
import { UpdateOrganizationMemberRoleUseCase } from '../../../../application/workspace/organizations/use-cases/update-organization-member-role-use-case';
import { UpdateOrganizationUseCase } from '../../../../application/workspace/organizations/use-cases/update-organization-use-case';
import {
  WORKSPACE_SELECTION_PORT,
  type WorkspaceSelectionPort,
} from '../../../../application/workspace/ports/workspace-selection.port';
import { ProjectFormFacade } from '../../../../application/workspace/projects/facades/project-form.facade';
import { CreateProjectUseCase } from '../../../../application/workspace/projects/use-cases/create-project-use-case';
import { DeleteProjectUseCase } from '../../../../application/workspace/projects/use-cases/delete-project-use-case';
import { ListOrganizationProjectsUseCase } from '../../../../application/workspace/projects/use-cases/list-organization-projects-use-case';
import { UpdateProjectUseCase } from '../../../../application/workspace/projects/use-cases/update-project-use-case';
import { OrganizationIdentifier } from '../../../../application/workspace/shared/services/identifiers/organization-identifier';
import { OrganizationMemberIdentifier } from '../../../../application/workspace/shared/services/identifiers/organization-member-identifier';
import { ProjectIdentifier } from '../../../../application/workspace/shared/services/identifiers/project-identifier';
import { ThemeManagementFacade } from '../../../../application/workspace/themes/facades/theme-management.facade';
import {
  ThemeAssetUriReaderPortToken,
  ThemeDocumentFileReaderPortToken,
  ThemeTemplateDownloadPortToken,
} from '../../../../application/workspace/themes/ports/theme-document-transfer.port';
import { ThemeDraftPortToken } from '../../../../application/workspace/themes/ports/theme-draft.port';
import { ThemeDocumentImportService } from '../../../../application/workspace/themes/services/theme-document-import.service';
import { ThemeDocumentTemplateFactory } from '../../../../application/workspace/themes/services/theme-document-template.factory';
import { ThemeIdentifier } from '../../../../application/workspace/themes/services/theme-identifier';
import { ImportSubmissionsToken } from '../../../../domains/game/imports/import-submission';
import { PredictionManagementRepositoryToken } from '../../../../domains/game/types/prediction/ports/prediction-management.repository';
import { QuizManagementRepositoryToken } from '../../../../domains/game/types/quiz/ports/quiz-management.repository';
import { type GameTypeCatalog, type GameTypeDescriptor } from '../../../../domains/game/types/shared/game-type-catalog';
import { StaticGameTypeCatalog } from '../../../../domains/game/types/shared/static-game-type-catalog';
import { MediaUploadPolicy } from '../../../../domains/media/media-upload-policy';
import { MediaSubmissionsToken } from '../../../../domains/media/ports/media-submissions';
import { OrganizationRepositoryToken } from '../../../../domains/organization/ports/organization-repository';
import { OrganizationFormService } from '../../../../domains/organization/services/organization-form.service';
import { ProjectRepositoryToken } from '../../../../domains/project/ports/project-repository';
import { ProjectFormService } from '../../../../domains/project/services/project-form.service';
import { ThemeRepositoryToken } from '../../../../domains/theme/ports/theme-repository';
import { ThemeDocumentNormalizer } from '../../../../domains/theme/services/theme-document-normalizer';
import { ThemeDraftPolicy } from '../../../../domains/theme/services/theme-draft-policy';
import { ThemePaletteGenerator } from '../../../../domains/theme/services/theme-palette-generator';
import { GraphqlImportSubmissions } from '../../../../infrastructure/game/imports/graphql-import-submissions';
import { GraphqlGameCatalogAdapter } from '../../../../infrastructure/game/management/graphql-game-catalog.adapter';
import { GraphqlPredictionManagementRepository } from '../../../../infrastructure/game/types/prediction/graphql-prediction-management.repository';
import { GraphqlQuestionMediaSubmission } from '../../../../infrastructure/game/types/quiz/graphql-question-media-submission';
import { GraphqlQuizManagementRepository } from '../../../../infrastructure/game/types/quiz/graphql-quiz-management.repository';
import { PlayableManagementGraphqlMapper } from '../../../../infrastructure/game/types/shared/playable-management-graphql.mapper';
import { GraphqlMediaSubmissions } from '../../../../infrastructure/media/graphql-media-submissions';
import { MediaSubmissionSenderToken } from '../../../../infrastructure/media/media-submission-sender';
import { GraphqlOrganizationRepository } from '../../../../infrastructure/organization/graphql-organization.repository';
import { GraphqlProjectRepository } from '../../../../infrastructure/project/graphql-project.repository';
import { BrowserThemeDocumentTransferAdapter } from '../../../../infrastructure/theme/browser-theme-document-transfer.adapter';
import { GraphqlThemeMediaSubmission } from '../../../../infrastructure/theme/graphql-theme-media-submission';
import { GraphqlThemeRepository } from '../../../../infrastructure/theme/graphql-theme-repository';
import { PersistedThemeDraftAdapter } from '../../../../infrastructure/theme/persisted-theme-draft.adapter';
import { PersistedWorkspaceSelectionAdapter } from '../../../../infrastructure/workspace/persisted-workspace-selection.adapter';
import { PredictionManagementRoutesFactory } from '../../../../presentation/game/types/prediction/routes/prediction-management-routes-factory';
import { QuizManagementRoutesFactory } from '../../../../presentation/game/types/quiz/routes/quiz-management-routes-factory';
import { PlayableItemEditorValidator } from '../../../../presentation/game/types/shared/management/playable-item-editor-validator';
import { ThemeRoutesFactory } from '../../../../presentation/theme/routes/theme-routes-factory';
import { DashboardRoutesFactory } from '../../../../presentation/workspace/dashboard/routes/dashboard-routes-factory';
import { OrganizationRoutesFactory } from '../../../../presentation/workspace/organizations/routes/organization-routes-factory';
import { AppProviderFactoryToken } from '../../app-provider-factory';
import { AppWorkspaceProviderFactory } from './app-workspace-provider-factory';

@injectable()
export class StaticGameTypeCatalogFactory implements GameTypeCatalogFactory {
  create(descriptors: readonly GameTypeDescriptor[]): GameTypeCatalog {
    return new StaticGameTypeCatalog(descriptors);
  }
}

export const workspaceContainerModule = new ContainerModule(({ bind }) => {
  bind(MediaUploadPolicy)
    .toDynamicValue(() => new MediaUploadPolicy())
    .inSingletonScope();
  bind(MediaSubmissionIdentifier)
    .toDynamicValue(() => new MediaSubmissionIdentifier())
    .inSingletonScope();
  bind(MediaProcessingFacade).toSelf().inSingletonScope();
  bind(MediaSubmissionSenderToken).to(GraphqlQuestionMediaSubmission).inSingletonScope();
  bind(MediaSubmissionSenderToken).to(GraphqlThemeMediaSubmission).inSingletonScope();
  bind(MediaSubmissionsToken).to(GraphqlMediaSubmissions).inSingletonScope();
  bind(ThemeIdentifier)
    .toDynamicValue(() => new ThemeIdentifier())
    .inSingletonScope();
  bind(ThemeDocumentNormalizer)
    .toDynamicValue(() => new ThemeDocumentNormalizer())
    .inSingletonScope();
  bind(ThemeManagementFacade).toSelf().inSingletonScope();
  bind(ThemeDocumentImportService).toSelf().inSingletonScope();
  bind(ThemeDocumentTemplateFactory).toSelf().inSingletonScope();
  bind(ThemeAssetUriReaderPortToken).to(BrowserThemeDocumentTransferAdapter).inSingletonScope();
  bind(ThemeDocumentFileReaderPortToken).to(BrowserThemeDocumentTransferAdapter).inSingletonScope();
  bind(ThemeTemplateDownloadPortToken).to(BrowserThemeDocumentTransferAdapter).inSingletonScope();
  bind(ThemePaletteGenerator)
    .toDynamicValue(() => new ThemePaletteGenerator())
    .inSingletonScope();
  bind(ThemeDraftPolicy).toSelf().inSingletonScope();
  bind(ThemeDraftPortToken).to(PersistedThemeDraftAdapter).inSingletonScope();
  bind(ThemeRepositoryToken).to(GraphqlThemeRepository).inSingletonScope();
  bind(AppWorkspaceProviderFactory).toSelf().inSingletonScope();
  bind(OrganizationIdentifier)
    .toDynamicValue(() => new OrganizationIdentifier())
    .inSingletonScope();
  bind(OrganizationMemberIdentifier)
    .toDynamicValue(() => new OrganizationMemberIdentifier())
    .inSingletonScope();
  bind(ProjectIdentifier)
    .toDynamicValue(() => new ProjectIdentifier())
    .inSingletonScope();
  bind(GameIdentifier)
    .toDynamicValue(() => new GameIdentifier())
    .inSingletonScope();
  bind(GameTypeIdentifier)
    .toDynamicValue(() => new GameTypeIdentifier())
    .inSingletonScope();
  bind('ManagementGameTypeIdParser').toService(GameTypeIdentifier);
  bind(PredictionPromptIdentifier)
    .toDynamicValue(() => new PredictionPromptIdentifier())
    .inSingletonScope();
  bind(QuizQuestionIdentifier)
    .toDynamicValue(() => new QuizQuestionIdentifier())
    .inSingletonScope();
  bind(PredictionContentImportExampleFactory).toSelf().inSingletonScope();
  bind(QuizQuestionImportExampleFactory).toSelf().inSingletonScope();
  bind(PlayableContentImportAcceptedTypesResolver).toSelf().inSingletonScope();
  bind(GraphqlGameCatalogAdapter).toSelf().inSingletonScope();
  bind(GraphqlPredictionManagementRepository).toSelf().inSingletonScope();
  bind(GraphqlQuizManagementRepository).toSelf().inSingletonScope();
  bind(PlayableManagementGraphqlMapper).toSelf().inSingletonScope();
  bind(PlayableContentValuePolicy).toSelf().inSingletonScope();
  bind(PlayableItemEditorValidator).toSelf().inSingletonScope();
  bind(StaticGameTypeCatalogFactory).toSelf().inSingletonScope();
  bind(GameTypeRegistry).toSelf().inSingletonScope();
  bind(PredictionGameTypeContributor).toSelf().inSingletonScope();
  bind(PredictionManagementFacade).toSelf().inSingletonScope();
  bind(PredictionManagementRoutesFactory).toSelf().inSingletonScope();
  bind(QuizGameTypeContributor).toSelf().inSingletonScope();
  bind(QuizManagementFacade).toSelf().inSingletonScope();
  bind(QuizManagementRoutesFactory).toSelf().inSingletonScope();
  bind(ImportSubmissionIdentifier)
    .toDynamicValue(() => new ImportSubmissionIdentifier())
    .inSingletonScope();
  bind(ImportRecoveryService).toSelf().inSingletonScope();
  bind(ImportSubmissionsToken).to(GraphqlImportSubmissions).inSingletonScope();
  bind(DashboardHomeActionsFacade).toSelf().inSingletonScope();
  bind(DashboardWorkspaceFacade).toSelf().inSingletonScope();
  bind(DashboardRoutesFactory).toSelf().inSingletonScope();
  bind(ListProjectGamesUseCase).toSelf().inSingletonScope();
  bind(CreateOrganizationUseCase).toSelf().inSingletonScope();
  bind(UpdateOrganizationUseCase).toSelf().inSingletonScope();
  bind(GetOrganizationDashboardUseCase).toSelf().inSingletonScope();
  bind(ListMyOrganizationsUseCase).toSelf().inSingletonScope();
  bind(ListOrganizationMembersUseCase).toSelf().inSingletonScope();
  bind(AddOrganizationMemberUseCase).toSelf().inSingletonScope();
  bind(RemoveOrganizationMemberUseCase).toSelf().inSingletonScope();
  bind(UpdateOrganizationMemberRoleUseCase).toSelf().inSingletonScope();
  bind(OrganizationFormService).toSelf().inSingletonScope();
  bind(OrganizationFormFacade).toSelf().inSingletonScope();
  bind(OrganizationManagementFacade).toSelf().inSingletonScope();
  bind(OrganizationRoutesFactory).toSelf().inSingletonScope();
  bind(ThemeRoutesFactory).toSelf().inSingletonScope();
  bind(CreateProjectUseCase).toSelf().inSingletonScope();
  bind(UpdateProjectUseCase).toSelf().inSingletonScope();
  bind(DeleteProjectUseCase).toSelf().inSingletonScope();
  bind(ListOrganizationProjectsUseCase).toSelf().inSingletonScope();
  bind(ProjectFormService).toSelf().inSingletonScope();
  bind(ProjectFormFacade).toSelf().inSingletonScope();
  bind<GameCatalogPort>(GameCatalogPortToken).toService(GraphqlGameCatalogAdapter);
  bind(PredictionManagementRepositoryToken).toService(GraphqlPredictionManagementRepository);
  bind(QuizManagementRepositoryToken).toService(GraphqlQuizManagementRepository);
  bind(GameTypeCatalogFactoryToken).toService(StaticGameTypeCatalogFactory);
  bind(GAME_TYPE_CATALOG_GATEWAY).toService(GameTypeRegistry);
  bind<GameTypeContributor>(GameTypeContributorToken).toService(PredictionGameTypeContributor);
  bind<GameTypeContributor>(GameTypeContributorToken).toService(QuizGameTypeContributor);
  bind(OrganizationRepositoryToken).to(GraphqlOrganizationRepository).inSingletonScope();
  bind(ProjectRepositoryToken).to(GraphqlProjectRepository).inSingletonScope();
  bind<WorkspaceSelectionPort>(WORKSPACE_SELECTION_PORT).to(PersistedWorkspaceSelectionAdapter).inSingletonScope();
  bind(AppProviderFactoryToken).toService(AppWorkspaceProviderFactory);
  bind<RouteFactory>(ROUTE_FACTORY).toService(DashboardRoutesFactory);
  bind<RouteFactory>(ROUTE_FACTORY).toService(PredictionManagementRoutesFactory);
  bind<RouteFactory>(ROUTE_FACTORY).toService(QuizManagementRoutesFactory);
  bind<RouteFactory>(ROUTE_FACTORY).toService(OrganizationRoutesFactory);
  bind<RouteFactory>(ROUTE_FACTORY).toService(ThemeRoutesFactory);
});
