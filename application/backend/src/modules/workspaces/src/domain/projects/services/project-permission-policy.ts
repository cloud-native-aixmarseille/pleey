import type { ActionPermission } from '@pleey/domain/permissions';
import type { OrganizationErrorCode } from '../../organizations/enums/organization-error-code.enum.js';
import { ProjectErrorCode } from '../enums/project-error-code.enum.js';
import type { ProjectPermissions } from '../value-objects/project-permissions.js';

export class ProjectPermissionPolicy {
  resolve(management: ActionPermission<OrganizationErrorCode>, projectCount: number): ProjectPermissions {
    return {
      update: management,
      delete:
        !management.allowed || projectCount > 1
          ? management
          : { allowed: false, reason: ProjectErrorCode.CANNOT_DELETE_LAST_PROJECT },
    };
  }
}
