import type { Permissions } from '@pleey/domain/permissions';
import type { OrganizationErrorCode } from '../../organizations/enums/organization-error-code.enum.js';
import type { ProjectErrorCode } from '../enums/project-error-code.enum.js';

export type ProjectPermissions = Permissions<{
  update: OrganizationErrorCode;
  delete: OrganizationErrorCode | ProjectErrorCode;
}>;
