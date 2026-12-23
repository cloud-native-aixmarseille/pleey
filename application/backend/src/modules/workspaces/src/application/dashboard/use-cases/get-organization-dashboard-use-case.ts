import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import { OrganizationNotFoundError } from '../../../domain/organizations/errors/index.js';
import type { OrganizationRepository } from '../../../domain/organizations/ports/organization.repository.js';
import { OrganizationRepositoryProvider } from '../../../domain/organizations/ports/organization.repository.js';
import type { OrganizationWithAccess } from '../../organizations/dto/organization-access.dto.js';
import { DefaultWorkspaceService } from '../../organizations/services/default-workspace-service.js';
import { OrganizationMembershipAccessService } from '../../organizations/services/organization-membership-access.service.js';
import {
  OrganizationDashboardReader,
  type OrganizationDashboardStats,
} from '../ports/organization-dashboard-reader.js';

interface OrganizationDashboard {
  organization: OrganizationWithAccess;
  stats: OrganizationDashboardStats;
}

/**
 * Use case for getting organization dashboard with aggregated stats
 */
@Injectable()
export class GetOrganizationDashboardUseCase {
  constructor(
    private readonly membershipAccess: OrganizationMembershipAccessService,
    private readonly defaultWorkspaceService: DefaultWorkspaceService,
    @Inject(OrganizationRepositoryProvider)
    private readonly organizationRepository: OrganizationRepository,
    @Inject(OrganizationDashboardReader)
    private readonly dashboardReader: OrganizationDashboardReader,
  ) {}

  async execute(organizationId: OrganizationId, requestingUserId: UserId): Promise<OrganizationDashboard> {
    await this.defaultWorkspaceService.ensure(requestingUserId);

    // Verify organization exists
    const organization = await this.organizationRepository.findById(organizationId);
    if (!organization) {
      throw new OrganizationNotFoundError({ organizationId });
    }

    const membership = await this.membershipAccess.requireMembership(organizationId, requestingUserId);

    // Get stats
    const stats = await this.dashboardReader.getOrganizationDashboardStats(organizationId);

    return {
      organization: this.membershipAccess.organizationAccess(organization, membership),
      stats,
    };
  }
}
