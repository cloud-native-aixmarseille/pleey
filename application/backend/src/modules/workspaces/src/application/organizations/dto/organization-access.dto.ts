import type { OrganizationRole } from '@pleey/domain/organization';
import type { Organization } from '../../../domain/organizations/entities/organization.js';
import type { OrganizationMember } from '../../../domain/organizations/entities/organization-member.js';
import type {
  OrganizationMemberPermissions,
  OrganizationPermissions,
} from '../../../domain/organizations/value-objects/organization-permissions.js';

export type OrganizationWithAccess = Organization & {
  readonly role: OrganizationRole;
  readonly permissions: OrganizationPermissions;
  readonly assignableRoles: readonly OrganizationRole[];
};

export type OrganizationMemberWithAccess = OrganizationMember & {
  readonly permissions: OrganizationMemberPermissions;
  readonly assignableRoles: readonly OrganizationRole[];
};
