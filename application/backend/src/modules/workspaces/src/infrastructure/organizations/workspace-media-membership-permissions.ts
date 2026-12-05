import { Injectable } from '@nestjs/common';
import { UserIdentifier } from '@pleey/backend-identity/api';
import { type MediaMembershipFacts, MediaMembershipPermissions } from '@pleey/backend-media/contracts';
import { OrganizationIdentifier } from '../../application/shared/services/identifiers/organization-identifier.js';
import { OrganizationMemberIdentifier } from '../../application/shared/services/identifiers/organization-member-identifier.js';
import { OrganizationMember } from '../../domain/organizations/entities/organization-member.js';

@Injectable()
export class WorkspaceMediaMembershipPermissions extends MediaMembershipPermissions {
  constructor(
    private readonly members: OrganizationMemberIdentifier,
    private readonly organizations: OrganizationIdentifier,
    private readonly users: UserIdentifier,
  ) {
    super();
  }
  canManageOrganization(facts: MediaMembershipFacts): boolean {
    return new OrganizationMember(
      this.members.parse(facts.id),
      this.organizations.parse(facts.organizationId),
      this.users.parse(facts.userId),
      facts.username,
      facts.role,
      facts.joinedAt,
    ).hasManagementPrivileges();
  }
}
