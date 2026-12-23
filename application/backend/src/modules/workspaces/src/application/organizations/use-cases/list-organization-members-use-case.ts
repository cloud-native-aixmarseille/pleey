import { Inject, Injectable } from '@nestjs/common';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { type UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import type { OrganizationMemberRepository } from '../../../domain/organizations/ports/organization-member.repository.js';
import { OrganizationMemberRepositoryProvider } from '../../../domain/organizations/ports/organization-member.repository.js';
import type { OrganizationMemberWithAccess } from '../dto/organization-access.dto.js';
import { OrganizationMembershipAccessService } from '../services/organization-membership-access.service.js';

interface ListOrganizationMembersQuery extends PaginationQuery {
  readonly organizationId: OrganizationId;
}

@Injectable()
export class ListOrganizationMembersUseCase {
  constructor(
    private readonly organizationMembershipAccess: OrganizationMembershipAccessService,
    @Inject(OrganizationMemberRepositoryProvider)
    private readonly memberRepository: OrganizationMemberRepository,
    private readonly paginationQueryNormalizer: PaginationQueryNormalizer,
  ) {}

  async execute(
    input: ListOrganizationMembersQuery,
    requestingUserId: UserId,
  ): Promise<PaginatedResult<OrganizationMemberWithAccess>> {
    await this.organizationMembershipAccess.assertOrganizationExists(input.organizationId);
    const membership = await this.organizationMembershipAccess.requireMembership(
      input.organizationId,
      requestingUserId,
    );
    const pagination = this.paginationQueryNormalizer.normalizeQuery(input);

    const page = await this.memberRepository.findPageByOrganization(
      input.organizationId,
      pagination.page,
      pagination.pageSize,
      pagination.search,
    );
    const ownerCount = await this.memberRepository.countOwnersByOrganization(input.organizationId);
    return {
      ...page,
      items: page.items.map((member) => this.organizationMembershipAccess.memberAccess(membership, member, ownerCount)),
    };
  }
}
