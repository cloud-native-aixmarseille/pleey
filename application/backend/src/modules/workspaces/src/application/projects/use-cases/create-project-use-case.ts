import { Inject, Injectable } from '@nestjs/common';
import { ThemeSelectionService } from '@pleey/backend-themes/api';
import { type UserId } from '@pleey/domain/identity';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import { OrganizationNotFoundError } from '../../../domain/organizations/errors/index.js';
import type { OrganizationRepository } from '../../../domain/organizations/ports/organization.repository.js';
import { OrganizationRepositoryProvider } from '../../../domain/organizations/ports/organization.repository.js';
import type { ProjectRepository } from '../../../domain/projects/ports/project.repository.js';
import { ProjectRepositoryProvider } from '../../../domain/projects/ports/project.repository.js';
import { OrganizationMembershipAccessService } from '../../organizations/services/organization-membership-access.service.js';
import type { CreateProjectDto } from '../dto/create-project-dto.js';
import { ProjectPermissionService, type ProjectWithAccess } from '../services/project-permission-service.js';

@Injectable()
export class CreateProjectUseCase {
  constructor(
    private readonly membershipAccess: OrganizationMembershipAccessService,
    private readonly projectPermissions: ProjectPermissionService,
    @Inject(ProjectRepositoryProvider)
    private readonly projectRepository: ProjectRepository,
    @Inject(OrganizationRepositoryProvider)
    private readonly organizationRepository: OrganizationRepository,
    private readonly themeSelection: ThemeSelectionService,
  ) {}

  async execute(
    organizationId: OrganizationId,
    dto: CreateProjectDto,
    requestingUserId: UserId,
  ): Promise<ProjectWithAccess> {
    const organization = await this.organizationRepository.findById(organizationId);
    if (!organization) {
      throw new OrganizationNotFoundError({ organizationId });
    }

    const membership = await this.membershipAccess.requireManager(organizationId, requestingUserId);

    if (dto.defaultThemeId != null) {
      await this.themeSelection.resolve(organizationId, { projectDefaultThemeId: dto.defaultThemeId });
    }

    const project = await this.projectRepository.create(organizationId, dto.name, dto.description ?? null, {
      defaultPartySettings: dto.defaultPartySettings ?? null,
      defaultThemeId: dto.defaultThemeId ?? null,
    });
    const projectCount = await this.projectRepository.countByOrganization(organizationId);
    return this.projectPermissions.projectAccess(project, membership, projectCount);
  }
}
