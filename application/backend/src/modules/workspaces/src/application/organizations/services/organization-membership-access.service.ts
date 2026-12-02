import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import type { OrganizationRole } from '@pleey/domain/organization';
import type { Organization, OrganizationId } from '../../../domain/organizations/entities/organization.js';
import type { OrganizationMember } from '../../../domain/organizations/entities/organization-member.js';
import { OrganizationNotFoundError } from '../../../domain/organizations/errors/index.js';
import type { OrganizationRepository } from '../../../domain/organizations/ports/organization.repository.js';
import { OrganizationRepositoryProvider } from '../../../domain/organizations/ports/organization.repository.js';
import type { OrganizationMemberRepository } from '../../../domain/organizations/ports/organization-member.repository.js';
import { OrganizationMemberRepositoryProvider } from '../../../domain/organizations/ports/organization-member.repository.js';
import {
  OrganizationMembershipPolicy,
  OrganizationMembershipPolicyProvider,
} from '../../../domain/organizations/services/organization-membership-policy.js';
import type { OrganizationMemberWithAccess, OrganizationWithAccess } from '../dto/organization-access.dto.js';

@Injectable()
export class OrganizationMembershipAccessService {
  constructor(
    @Inject(OrganizationRepositoryProvider)
    private readonly organizationRepository: OrganizationRepository,
    @Inject(OrganizationMemberRepositoryProvider)
    private readonly memberRepository: OrganizationMemberRepository,
    @Inject(OrganizationMembershipPolicyProvider)
    private readonly membershipPolicy: OrganizationMembershipPolicy,
  ) {}

  async assertOrganizationExists(organizationId: OrganizationId): Promise<void> {
    const organization = await this.organizationRepository.findById(organizationId);

    if (!organization) {
      throw new OrganizationNotFoundError({ organizationId });
    }
  }

  async requireMembership(organizationId: OrganizationId, requestingUserId: UserId): Promise<OrganizationMember> {
    const requestingMember = await this.memberRepository.findByOrganizationAndUser(organizationId, requestingUserId);

    if (!requestingMember) {
      throw new OrganizationNotFoundError({
        organizationId,
        reason: 'membershipRequired',
        requestingUserId,
      });
    }

    return requestingMember;
  }

  findMembership(organizationId: OrganizationId, userId: UserId): Promise<OrganizationMember | null> {
    return this.memberRepository.findByOrganizationAndUser(organizationId, userId);
  }

  organizationAccess(organization: Organization, member: OrganizationMember): OrganizationWithAccess {
    return Object.assign(organization, {
      role: member.role,
      permissions: this.membershipPolicy.organizationPermissions(member),
      assignableRoles: this.membershipPolicy.assignableRoles(member),
    });
  }

  memberAccess(
    member: OrganizationMember,
    target: OrganizationMember,
    ownerCount: number,
  ): OrganizationMemberWithAccess {
    return Object.assign(target, this.membershipPolicy.memberAccess(member, target, ownerCount));
  }

  permissions(member: OrganizationMember | null) {
    return this.membershipPolicy.organizationPermissions(member);
  }

  async requireManager(organizationId: OrganizationId, requestingUserId: UserId): Promise<OrganizationMember> {
    const requestingMember = await this.requireMembership(organizationId, requestingUserId);

    this.membershipPolicy.assertCanManageMembers(requestingMember);

    return requestingMember;
  }

  assertRoleChange(
    member: OrganizationMember | null,
    target: OrganizationMember,
    role: OrganizationRole,
    ownerCount: number,
  ): void {
    this.membershipPolicy.assertAllowed(this.membershipPolicy.changeRole(member, target, role, ownerCount), {
      memberId: target.id,
      requestedRole: role,
    });
  }

  assertMemberRemoval(member: OrganizationMember | null, target: OrganizationMember, ownerCount: number): void {
    this.membershipPolicy.assertAllowed(this.membershipPolicy.removeMember(member, target, ownerCount), {
      memberId: target.id,
    });
  }

  assertCanAssignRole(requestingMember: OrganizationMember, role: OrganizationRole): void {
    this.membershipPolicy.assertCanAssignRole(requestingMember, role);
  }

  assertCanManageMember(requestingMember: OrganizationMember, targetMember: OrganizationMember): void {
    this.membershipPolicy.assertCanManageMember(requestingMember, targetMember);
  }

  async assertOwnerCountCanShrink(organizationId: OrganizationId): Promise<void> {
    const ownerCount = await this.memberRepository.countOwnersByOrganization(organizationId);

    this.membershipPolicy.assertOwnerCountCanShrink(ownerCount);
  }
}
