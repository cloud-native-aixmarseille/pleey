import { Module } from '@nestjs/common';
import { DrizzleProjectGames } from '@pleey/backend-games/persistence';
import { IdentityAccessModule } from '@pleey/backend-identity/persistence';
import { DefaultWorkspacePolicy } from '@pleey/backend-workspaces/api';
import {
  AddMemberToOrganizationUseCase,
  CreateOrganizationUseCase,
  CreateProjectUseCase,
  DefaultWorkspacePersistenceProvider,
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
import { ProjectPermissionPolicy } from '@pleey/backend-workspaces/domain';
import {
  DrizzleDefaultWorkspacePersistence,
  DrizzleOrganizationDashboardReader,
  DrizzleWorkspaceGameManagementAdapter,
} from '@pleey/backend-workspaces/infrastructure';
import { ProjectGames } from '@pleey/backend-workspaces/persistence';
import { OrganizationResolver } from '../../../presentation/organization/graphql/organization-resolver.js';
import { ProjectResolver } from '../../../presentation/project/graphql/project-resolver.js';
import { GameModule } from '../game/game-module.js';
import { IdentityModule } from '../identity/identity-module.js';
import { SharedServicesModule } from '../shared/shared-services.module.js';
import { ThemeModule } from '../theme/theme-module.js';
import { OrganizationAccessModule } from './organization-access-module.js';

@Module({
  imports: [
    OrganizationAccessModule,
    ThemeModule,
    IdentityModule,
    IdentityAccessModule,
    GameModule,
    SharedServicesModule,
  ],
  providers: [
    DrizzleOrganizationDashboardReader,
    { provide: OrganizationDashboardReader, useExisting: DrizzleOrganizationDashboardReader },
    ProjectPermissionService,
    { provide: ProjectPermissionPolicy, useValue: new ProjectPermissionPolicy() },
    // Repository implementations
    DrizzleProjectGames,
    { provide: ProjectGames, useExisting: DrizzleProjectGames },
    DrizzleWorkspaceGameManagementAdapter,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    ProjectIdentifier,

    // Repository bindings
    {
      provide: WorkspaceGameManagementPort,
      useExisting: DrizzleWorkspaceGameManagementAdapter,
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
    DefaultWorkspacePolicy,
    DrizzleDefaultWorkspacePersistence,
    { provide: DefaultWorkspacePersistenceProvider, useExisting: DrizzleDefaultWorkspacePersistence },
    CreateProjectUseCase,
    UpdateProjectUseCase,
    DeleteProjectUseCase,
    ListOrganizationProjectsUseCase,
    OrganizationResolver,
    ProjectResolver,
  ],
})
export class OrganizationModule {}
