import { Inject, Injectable } from '@nestjs/common';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { type UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import { OrganizationNotFoundError } from '../../../domain/organizations/errors/index.js';
import type { OrganizationRepository } from '../../../domain/organizations/ports/organization.repository.js';
import { OrganizationRepositoryProvider } from '../../../domain/organizations/ports/organization.repository.js';
import type { ProjectRepository } from '../../../domain/projects/ports/project.repository.js';
import { ProjectRepositoryProvider } from '../../../domain/projects/ports/project.repository.js';
import { OrganizationMembershipAccessService } from '../../organizations/services/organization-membership-access.service.js';
import { ProjectPermissionService, type ProjectWithAccess } from '../services/project-permission-service.js';

interface ListOrganizationProjectsQuery extends PaginationQuery {
  readonly organizationId: OrganizationId;
}

@Injectable()
export class ListOrganizationProjectsUseCase {
  constructor(
    private readonly membershipAccess: OrganizationMembershipAccessService,
    private readonly projectPermissions: ProjectPermissionService,
    @Inject(ProjectRepositoryProvider)
    private readonly projectRepository: ProjectRepository,
    @Inject(OrganizationRepositoryProvider)
    private readonly organizationRepository: OrganizationRepository,
    private readonly paginationQueryNormalizer: PaginationQueryNormalizer,
  ) {}

  async execute(input: ListOrganizationProjectsQuery, userId: UserId): Promise<PaginatedResult<ProjectWithAccess>> {
    const pagination = this.paginationQueryNormalizer.normalizeQuery(input);
    const organization = await this.organizationRepository.findById(input.organizationId);
    if (!organization) {
      throw new OrganizationNotFoundError({ organizationId: input.organizationId });
    }

    const membership = await this.membershipAccess.requireMembership(input.organizationId, userId);

    const page = await this.projectRepository.findPageByOrganization(
      input.organizationId,
      pagination.page,
      pagination.pageSize,
      pagination.search,
    );
    return {
      ...page,
      items: page.items.map((project) => this.projectPermissions.projectAccess(project, membership, page.overallCount)),
    };
  }
}
