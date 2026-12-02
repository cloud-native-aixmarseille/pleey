import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import { type ProjectId } from '@pleey/domain/project';
import { ProjectNotFoundError } from '../../../domain/projects/errors/index.js';
import type { ProjectRepository } from '../../../domain/projects/ports/project.repository.js';
import { ProjectRepositoryProvider } from '../../../domain/projects/ports/project.repository.js';
import { OrganizationMembershipAccessService } from '../../organizations/services/organization-membership-access.service.js';

@Injectable()
export class ProjectAccessService {
  constructor(
    @Inject(ProjectRepositoryProvider)
    private readonly projectRepository: ProjectRepository,
    private readonly membershipAccess: OrganizationMembershipAccessService,
  ) {}

  async assertCanManageProject(projectId: ProjectId, userId: UserId): Promise<void> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      throw new ProjectNotFoundError({ projectId });
    }

    const membership = await this.membershipAccess.findMembership(project.organizationId, userId);
    if (!membership) {
      throw new ProjectNotFoundError({
        organizationId: project.organizationId,
        projectId,
        userId,
      });
    }
  }
}
