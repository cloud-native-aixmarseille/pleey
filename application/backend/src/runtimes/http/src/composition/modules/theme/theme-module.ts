import { Module } from '@nestjs/common';
import {
  GetThemeAccessUseCase,
  GetThemeUseCase,
  ListThemesUseCase,
  SaveThemeUseCase,
  ThemeDocumentValidator,
  ThemeIdentifier,
  ThemePermissionService,
  ThemeSelectionService,
  WorkspaceAccessProvider,
} from '@pleey/backend-themes/application';
import { ThemeDocumentNormalizer, ThemePermissionPolicy, ThemeRepository } from '@pleey/backend-themes/domain';
import { DrizzleThemeRepository, THEME_ORGANIZATION_IDENTIFIER } from '@pleey/backend-themes/infrastructure';
import { OrganizationAuthorization, OrganizationIdentifier } from '@pleey/backend-workspaces/application';
import { ThemeDocumentScalar } from '../../../presentation/theme/graphql/theme-document-scalar.js';
import { ThemeResolver } from '../../../presentation/theme/graphql/theme-resolver.js';
import { IdentityModule } from '../identity/identity-module.js';
import { OrganizationAccessModule } from '../organization/organization-access-module.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';
@Module({
  imports: [OrganizationAccessModule, IdentityModule, SharedServicesModule],
  providers: [
    ThemeIdentifier,
    OrganizationIdentifier,
    { provide: THEME_ORGANIZATION_IDENTIFIER, useExisting: OrganizationIdentifier },
    { provide: WorkspaceAccessProvider, useExisting: OrganizationAuthorization },
    { provide: ThemeDocumentNormalizer, useValue: new ThemeDocumentNormalizer() },
    ThemeDocumentValidator,
    DrizzleThemeRepository,
    { provide: ThemeRepository, useExisting: DrizzleThemeRepository },
    ThemeSelectionService,
    ThemePermissionService,
    { provide: ThemePermissionPolicy, useValue: new ThemePermissionPolicy() },
    ListThemesUseCase,
    GetThemeAccessUseCase,
    GetThemeUseCase,
    SaveThemeUseCase,
    ThemeDocumentScalar,
    ThemeResolver,
  ],
  exports: [ThemeSelectionService, ThemeDocumentValidator, ThemeIdentifier],
})
export class ThemeModule {}
