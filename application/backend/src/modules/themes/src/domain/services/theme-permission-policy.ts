import type { OrganizationPermissionReason } from '@pleey/domain/organization';
import type { ActionPermission } from '@pleey/domain/permissions';
import type { ThemePermissions } from '@pleey/domain/theme';

export class ThemePermissionPolicy {
  resolve(management: ActionPermission<OrganizationPermissionReason>): ThemePermissions {
    return { read: { allowed: true, reason: null }, create: management, update: management, uploadAsset: management };
  }
}
