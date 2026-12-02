import { Inject, Injectable } from '@nestjs/common';
import { ThemeSelectionService } from '@pleey/backend-themes/api';
import { type UserId } from '@pleey/domain/identity';
import type { ProjectId } from '../../../domain/projects/entities/project.js';
import { ProjectNotFoundError } from '../../../domain/projects/errors/index.js';
import type { ProjectRepository } from '../../../domain/projects/ports/project.repository.js';
import { ProjectRepositoryProvider } from '../../../domain/projects/ports/project.repository.js';
import type { UpdateProjectDto } from '../dto/update-project-dto.js';
import { ProjectPermissionService, type ProjectWithAccess } from '../services/project-permission-service.js';

@Injectable()
export class UpdateProjectUseCase {
  constructor(
    private readonly projectPermissions: ProjectPermissionService,
    @Inject(ProjectRepositoryProvider)
    private readonly projectRepository: ProjectRepository,
    private readonly themeSelection: ThemeSelectionService,
  ) {}

  async execute(projectId: ProjectId, dto: UpdateProjectDto, requestingUserId: UserId): Promise<ProjectWithAccess> {
    const project = await this.projectRepository.findById(projectId);

    if (!project) {
      throw new ProjectNotFoundError({ projectId });
    }

    const membership = await this.projectPermissions.requireMembership(project, requestingUserId);
    const projectCount = await this.projectRepository.countByOrganization(project.organizationId);
    const access = this.projectPermissions.projectAccess(project, membership, projectCount);
    this.projectPermissions.assertAllowed(access.permissions.update, projectId);

    if (dto.defaultThemeId != null) {
      await this.themeSelection.resolve(project.organizationId, { projectDefaultThemeId: dto.defaultThemeId });
    }

    const updated = await this.projectRepository.update(projectId, dto.name, dto.description ?? null, {
      defaultPartySettings: dto.defaultPartySettings ?? null,
      defaultThemeId: dto.defaultThemeId,
    });
    return this.projectPermissions.projectAccess(updated, membership, projectCount);
  }
}
