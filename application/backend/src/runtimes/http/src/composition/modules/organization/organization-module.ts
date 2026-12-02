import { Module } from '@nestjs/common';
import { PrismaPartySettingsMapper } from '@pleey/backend-database/mapping';
import {
  AddMemberToOrganizationUseCase,
  CreateOrganizationUseCase,
  CreateProjectUseCase,
  DefaultWorkspaceService,
  DeleteProjectUseCase,
  GetOrganizationDashboardUseCase,
  ListOrganizationMembersUseCase,
  ListOrganizationProjectsUseCase,
  ListUserOrganizationsUseCase,
  OrganizationDashboardReader,
  OrganizationIdentifier,
  OrganizationMemberIdentifier,
  ProjectIdentifier,
  ProjectPermissionService,
  RemoveMemberFromOrganizationUseCase,
  UpdateOrganizationMemberRoleUseCase,
  UpdateOrganizationUseCase,
  UpdateProjectUseCase,
  WorkspaceGameManagementPort,
} from '@pleey/backend-workspaces/application';

import { ProjectPermissionPolicy, ProjectRepositoryProvider } from '@pleey/backend-workspaces/domain';
import {
  PrismaOrganizationDashboardReader,
  PrismaProjectRepository,
  PrismaWorkspaceGameManagementAdapter,
} from '@pleey/backend-workspaces/infrastructure';
import { OrganizationResolver } from '../../../presentation/organization/graphql/organization-resolver.js';
import { ProjectResolver } from '../../../presentation/project/graphql/project-resolver.js';
import { DatabaseModule } from '../database/database-module.js';
import { GameModule } from '../game/game-module.js';
import { IdentityModule } from '../identity/identity-module.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';
import { ThemeModule } from '../theme/theme-module.js';
import { OrganizationAccessModule } from './organization-access-module.js';

@Module({
  imports: [OrganizationAccessModule, ThemeModule, IdentityModule, DatabaseModule, GameModule, SharedServicesModule],
  providers: [
    PrismaOrganizationDashboardReader,
    { provide: OrganizationDashboardReader, useExisting: PrismaOrganizationDashboardReader },
    ProjectPermissionService,
    { provide: ProjectPermissionPolicy, useValue: new ProjectPermissionPolicy() },
    // Repository implementations
    PrismaProjectRepository,
    PrismaPartySettingsMapper,
    PrismaWorkspaceGameManagementAdapter,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    ProjectIdentifier,

    // Repository bindings
    {
      provide: ProjectRepositoryProvider,
      useExisting: PrismaProjectRepository,
    },
    {
      provide: WorkspaceGameManagementPort,
      useExisting: PrismaWorkspaceGameManagementAdapter,
    },

    // Use cases
    CreateOrganizationUseCase,
    UpdateOrganizationUseCase,
    ListUserOrganizationsUseCase,
    ListOrganizationMembersUseCase,
    AddMemberToOrganizationUseCase,
    RemoveMemberFromOrganizationUseCase,
    UpdateOrganizationMemberRoleUseCase,
    GetOrganizationDashboardUseCase,
    DefaultWorkspaceService,
    CreateProjectUseCase,
    UpdateProjectUseCase,
    DeleteProjectUseCase,
    ListOrganizationProjectsUseCase,
    OrganizationResolver,
    ProjectResolver,
  ],
})
export class OrganizationModule {}
