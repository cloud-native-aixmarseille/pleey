import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import type { OrganizationMemberId } from '../../../domain/organizations/entities/organization-member.js';
import { MemberNotFoundError } from '../../../domain/organizations/errors/index.js';
import type { OrganizationMemberRepository } from '../../../domain/organizations/ports/organization-member.repository.js';
import { OrganizationMemberRepositoryProvider } from '../../../domain/organizations/ports/organization-member.repository.js';
import { OrganizationMembershipAccessService } from '../services/organization-membership-access.service.js';

/**
 * Use case for removing a member from an organization
 * Requires management privileges, cannot remove the last owner
 */
@Injectable()
export class RemoveMemberFromOrganizationUseCase {
  constructor(
    private readonly organizationMembershipAccess: OrganizationMembershipAccessService,
    @Inject(OrganizationMemberRepositoryProvider)
    private readonly memberRepository: OrganizationMemberRepository,
  ) {}

  async execute(memberId: OrganizationMemberId, requestingUserId: UserId): Promise<void> {
    const memberToRemove = await this.memberRepository.findById(memberId);
    if (!memberToRemove) {
      throw new MemberNotFoundError({ memberId });
    }

    await this.memberRepository.withOrganizationLock(memberToRemove.organizationId, async (members) => {
      const target = await members.findById(memberId);
      const requester = await members.findByOrganizationAndUser(memberToRemove.organizationId, requestingUserId);
      if (!target || !requester) throw new MemberNotFoundError({ memberId });
      const ownerCount = await members.countOwnersByOrganization(target.organizationId);
      this.organizationMembershipAccess.assertMemberRemoval(requester, target, ownerCount);
      await members.delete(memberId);
    });
  }
}
