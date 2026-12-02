import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import { OrganizationRole } from '@pleey/domain/organization';
import { DEFAULT_PARTY_SETTINGS } from '@pleey/domain/party';
import type { OrganizationRepository } from '../../../domain/organizations/ports/organization.repository.js';
import { OrganizationRepositoryProvider } from '../../../domain/organizations/ports/organization.repository.js';
import type { OrganizationMemberRepository } from '../../../domain/organizations/ports/organization-member.repository.js';
import { OrganizationMemberRepositoryProvider } from '../../../domain/organizations/ports/organization-member.repository.js';
import type { ProjectRepository } from '../../../domain/projects/ports/project.repository.js';
import { ProjectRepositoryProvider } from '../../../domain/projects/ports/project.repository.js';

const DEFAULT_ORGANIZATION_NAME = 'Default';
const DEFAULT_PROJECT_NAME = 'Default';

@Injectable()
export class DefaultWorkspaceService {
  constructor(
    @Inject(OrganizationRepositoryProvider)
    private readonly organizationRepository: OrganizationRepository,
    @Inject(OrganizationMemberRepositoryProvider)
    private readonly memberRepository: OrganizationMemberRepository,
    @Inject(ProjectRepositoryProvider)
    private readonly projectRepository: ProjectRepository,
  ) {}

  async ensure(userId: UserId): Promise<void> {
    const membership = await this.memberRepository.findLatestByUser(userId);

    if (!membership) {
      const organization = await this.organizationRepository.create(DEFAULT_ORGANIZATION_NAME, null, {
        defaultPartySettings: DEFAULT_PARTY_SETTINGS,
      });

      await this.memberRepository.create(organization.id, userId, OrganizationRole.OWNER);

      await this.projectRepository.create(organization.id, DEFAULT_PROJECT_NAME, null, {
        defaultPartySettings: DEFAULT_PARTY_SETTINGS,
      });

      return;
    }

    const primaryOrganizationId = membership.organizationId;
    const projectCount = await this.projectRepository.countByOrganization(primaryOrganizationId);

    if (projectCount === 0) {
      await this.projectRepository.create(primaryOrganizationId, DEFAULT_PROJECT_NAME, null, {
        defaultPartySettings: DEFAULT_PARTY_SETTINGS,
      });
    }
  }
}
