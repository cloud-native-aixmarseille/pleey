import type { Permissions } from '@pleey/domain/permissions';
import type { OrganizationErrorCode } from '../enums/organization-error-code.enum.js';

export type OrganizationPermissions = Permissions<{
  read: OrganizationErrorCode;
  update: OrganizationErrorCode;
  createProject: OrganizationErrorCode;
  manageMembers: OrganizationErrorCode;
}>;

export type OrganizationMemberPermissions = Permissions<{
  updateRole: OrganizationErrorCode;
  remove: OrganizationErrorCode;
}>;
