import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import type { ProjectId } from '../../../domain/projects/entities/project.js';
import {
  ProjectMigrationTargetInvalidError,
  ProjectMigrationTargetNotFoundError,
  ProjectMigrationTargetRequiredError,
  ProjectNotFoundError,
} from '../../../domain/projects/errors/index.js';
import { WorkspaceGameManagementPort } from '../../ports/workspace-game-management.port.js';
import { ProjectPermissionService } from '../services/project-permission-service.js';

@Injectable()
export class DeleteProjectUseCase {
  constructor(
    private readonly projectPermissions: ProjectPermissionService,
    @Inject(WorkspaceGameManagementPort)
    private readonly workspaceGameManagement: WorkspaceGameManagementPort,
  ) {}

  async execute(projectId: ProjectId, requestingUserId: UserId, migrationProjectId?: ProjectId): Promise<void> {
    await this.workspaceGameManagement.removeProject(
      projectId,
      requestingUserId,
      migrationProjectId,
      ({ project, membership, projectCount, gameCount: projectGameCount, target: migrationProject }) => {
        if (!project || !membership) {
          throw new ProjectNotFoundError({ projectId });
        }

        const access = this.projectPermissions.projectAccess(project, membership, projectCount);
        this.projectPermissions.assertAllowed(access.permissions.delete, projectId);

        if (projectGameCount > 0) {
          if (migrationProjectId === undefined || migrationProjectId === null) {
            throw new ProjectMigrationTargetRequiredError({
              projectGameCount,
              projectId,
            });
          }

          if (migrationProjectId === projectId) {
            throw new ProjectMigrationTargetInvalidError({
              migrationProjectId,
              projectId,
            });
          }

          if (!migrationProject || migrationProject.organizationId !== project.organizationId) {
            throw new ProjectMigrationTargetNotFoundError({
              migrationProjectId,
              organizationId: project.organizationId,
              projectId,
            });
          }
          return { moveGamesTo: migrationProject.id };
        }
        return null;
      },
    );
  }
}
