import { Module } from '@nestjs/common';
import {
  GetThemeAccessUseCase,
  GetThemeAssetUseCase,
  GetThemeUseCase,
  ListThemesUseCase,
  SaveThemeUseCase,
  ThemeAssetIdentifier,
  ThemeDocumentValidator,
  ThemeIdentifier,
  ThemeImageProcessorPort,
  ThemePermissionService,
  ThemeSelectionService,
  UploadThemeAssetUseCase,
  WorkspaceAccessProvider,
} from '@pleey/backend-themes/application';
import { ThemeDocumentNormalizer, ThemePermissionPolicy, ThemeRepository } from '@pleey/backend-themes/domain';
import {
  PrismaThemeRepository,
  SharpThemeImageProcessor,
  THEME_ORGANIZATION_IDENTIFIER,
} from '@pleey/backend-themes/infrastructure';
import { OrganizationAuthorization, OrganizationIdentifier } from '@pleey/backend-workspaces/application';
import { ThemeAssetUploadReader } from '../../../presentation/theme/graphql/theme-asset-upload-reader.js';
import { ThemeDocumentScalar } from '../../../presentation/theme/graphql/theme-document-scalar.js';
import { ThemeResolver } from '../../../presentation/theme/graphql/theme-resolver.js';
import { ThemeAssetController } from '../../../presentation/theme/http/theme-asset-controller.js';
import { DatabaseModule } from '../database/database-module.js';
import { IdentityModule } from '../identity/identity-module.js';
import { OrganizationAccessModule } from '../organization/organization-access-module.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';
@Module({
  imports: [OrganizationAccessModule, DatabaseModule, IdentityModule, SharedServicesModule],
  providers: [
    ThemeIdentifier,
    OrganizationIdentifier,
    { provide: THEME_ORGANIZATION_IDENTIFIER, useExisting: OrganizationIdentifier },
    { provide: WorkspaceAccessProvider, useExisting: OrganizationAuthorization },
    ThemeAssetIdentifier,
    { provide: ThemeDocumentNormalizer, useValue: new ThemeDocumentNormalizer() },
    ThemeDocumentValidator,
    PrismaThemeRepository,
    { provide: ThemeRepository, useExisting: PrismaThemeRepository },
    ThemeSelectionService,
    ThemePermissionService,
    { provide: ThemePermissionPolicy, useValue: new ThemePermissionPolicy() },
    ListThemesUseCase,
    GetThemeAccessUseCase,
    GetThemeUseCase,
    SaveThemeUseCase,
    UploadThemeAssetUseCase,
    GetThemeAssetUseCase,
    ThemeAssetUploadReader,
    ThemeDocumentScalar,
    ThemeResolver,
    SharpThemeImageProcessor,
    { provide: ThemeImageProcessorPort, useExisting: SharpThemeImageProcessor },
  ],
  controllers: [ThemeAssetController],
  exports: [ThemeSelectionService, ThemeDocumentValidator, ThemeIdentifier],
})
export class ThemeModule {}
