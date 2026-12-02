import { Inject, Injectable } from '@nestjs/common';
import { UserDirectory } from '@pleey/backend-identity/api';
import { type UserId } from '@pleey/domain/identity';
import type { OrganizationId } from '../../../domain/organizations/entities/organization.js';
import { MemberAlreadyExistsError, MemberUserNotFoundError } from '../../../domain/organizations/errors/index.js';
import type { OrganizationMemberRepository } from '../../../domain/organizations/ports/organization-member.repository.js';
import { OrganizationMemberRepositoryProvider } from '../../../domain/organizations/ports/organization-member.repository.js';
import type { AddMemberDto } from '../dto/add-member-dto.js';
import type { OrganizationMemberWithAccess } from '../dto/organization-access.dto.js';
import { OrganizationMembershipAccessService } from '../services/organization-membership-access.service.js';

/**
 * Use case for adding a member to an organization
 * Requires management privileges in the organization
 */
@Injectable()
export class AddMemberToOrganizationUseCase {
  constructor(
    private readonly organizationMembershipAccess: OrganizationMembershipAccessService,
    @Inject(OrganizationMemberRepositoryProvider)
    private readonly memberRepository: OrganizationMemberRepository,
    private readonly userRepository: UserDirectory,
  ) {}

  async execute(
    organizationId: OrganizationId,
    dto: AddMemberDto,
    requestingUserId: UserId,
  ): Promise<OrganizationMemberWithAccess> {
    await this.organizationMembershipAccess.assertOrganizationExists(organizationId);
    const requestingMember = await this.organizationMembershipAccess.requireManager(organizationId, requestingUserId);
    this.organizationMembershipAccess.assertCanAssignRole(requestingMember, dto.role);

    const memberUserId = await this.resolveMemberUserId(dto.usernameOrEmail);

    const existingMember = await this.memberRepository.findByOrganizationAndUser(organizationId, memberUserId);
    if (existingMember) {
      throw new MemberAlreadyExistsError({ memberUserId, organizationId });
    }

    const member = await this.memberRepository.create(organizationId, memberUserId, dto.role);
    const ownerCount = await this.memberRepository.countOwnersByOrganization(organizationId);
    return this.organizationMembershipAccess.memberAccess(requestingMember, member, ownerCount);
  }

  private async resolveMemberUserId(usernameOrEmail: string): Promise<UserId> {
    const normalizedUsernameOrEmail = usernameOrEmail.trim();
    const user = normalizedUsernameOrEmail.includes('@')
      ? ((await this.userRepository.findByEmail(normalizedUsernameOrEmail)) ??
        (await this.userRepository.findByUsername(normalizedUsernameOrEmail)))
      : await this.userRepository.findByUsername(normalizedUsernameOrEmail);

    if (!user) {
      throw new MemberUserNotFoundError({ usernameOrEmail: normalizedUsernameOrEmail });
    }

    return user.id;
  }
}
