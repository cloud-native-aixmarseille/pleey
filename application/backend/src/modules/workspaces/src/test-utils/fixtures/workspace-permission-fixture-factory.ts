import { OrganizationAuthorization } from '../../application/organizations/services/organization-authorization.js';
import { OrganizationMembershipAccessService } from '../../application/organizations/services/organization-membership-access.service.js';
import { ProjectPermissionService } from '../../application/projects/services/project-permission-service.js';
import type { OrganizationRepository } from '../../domain/organizations/ports/organization.repository.js';
import type { OrganizationMemberRepository } from '../../domain/organizations/ports/organization-member.repository.js';
import { OrganizationMembershipPolicy } from '../../domain/organizations/services/organization-membership-policy.js';
import { ProjectPermissionPolicy } from '../../domain/projects/services/project-permission-policy.js';
import { createOrganizationRepositoryMock } from '../mock-factories/organization.mock-factory.js';

export function createWorkspacePermissionServices(
  memberRepository: OrganizationMemberRepository,
  organizationRepository: OrganizationRepository = createOrganizationRepositoryMock(),
) {
  const membershipAccess = new OrganizationMembershipAccessService(
    organizationRepository,
    memberRepository,
    new OrganizationMembershipPolicy(),
  );
  return {
    membershipAccess,
    organizationAuthorization: new OrganizationAuthorization(membershipAccess),
    projectPermissions: new ProjectPermissionService(membershipAccess, new ProjectPermissionPolicy()),
  };
}
