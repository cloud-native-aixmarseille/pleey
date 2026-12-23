import { Inject, Injectable } from '@nestjs/common';
import { ThemeError } from '@pleey/backend-themes/contracts';
import { type UserId } from '@pleey/domain/identity';
import { OrganizationRole } from '@pleey/domain/organization';
import { ThemeErrorCode } from '@pleey/domain/theme';
import { OrganizationNameAlreadyExistsError } from '../../../domain/organizations/errors/index.js';
import type { OrganizationRepository } from '../../../domain/organizations/ports/organization.repository.js';
import { OrganizationRepositoryProvider } from '../../../domain/organizations/ports/organization.repository.js';
import type { OrganizationMemberRepository } from '../../../domain/organizations/ports/organization-member.repository.js';
import { OrganizationMemberRepositoryProvider } from '../../../domain/organizations/ports/organization-member.repository.js';
import type { ProjectRepository } from '../../../domain/projects/ports/project.repository.js';
import { ProjectRepositoryProvider } from '../../../domain/projects/ports/project.repository.js';
import type { CreateOrganizationDto } from '../dto/create-organization-dto.js';
import type { OrganizationWithAccess } from '../dto/organization-access.dto.js';
import { OrganizationMembershipAccessService } from '../services/organization-membership-access.service.js';

const DEFAULT_PROJECT_NAME = 'Default';

/**
 * Use case for creating a new organization
 * The user who creates the organization becomes the owner
 */
@Injectable()
export class CreateOrganizationUseCase {
  constructor(
    private readonly membershipAccess: OrganizationMembershipAccessService,
    @Inject(OrganizationRepositoryProvider)
    private readonly organizationRepository: OrganizationRepository,
    @Inject(OrganizationMemberRepositoryProvider)
    private readonly memberRepository: OrganizationMemberRepository,
    @Inject(ProjectRepositoryProvider)
    private readonly projectRepository: ProjectRepository,
  ) {}

  async execute(dto: CreateOrganizationDto, creatorUserId: UserId): Promise<OrganizationWithAccess> {
    // Check if organization name already exists
    if (dto.defaultThemeId?.startsWith('custom:'))
      throw new ThemeError(ThemeErrorCode.INVALID_SELECTION, { themeId: dto.defaultThemeId });

    const existing = await this.organizationRepository.findByName(dto.name);
    if (existing) {
      throw new OrganizationNameAlreadyExistsError({ name: dto.name });
    }

    // Create the organization
    const organization = await this.organizationRepository.create(dto.name, dto.description || null, {
      defaultPartySettings: dto.defaultPartySettings ?? null,
      defaultThemeId: dto.defaultThemeId ?? null,
    });

    // Add the creator as owner
    const membership = await this.memberRepository.create(organization.id, creatorUserId, OrganizationRole.OWNER);

    await this.projectRepository.create(organization.id, DEFAULT_PROJECT_NAME, null, {
      defaultPartySettings: dto.defaultPartySettings ?? null,
    });

    return this.membershipAccess.organizationAccess(organization, membership);
  }
}
