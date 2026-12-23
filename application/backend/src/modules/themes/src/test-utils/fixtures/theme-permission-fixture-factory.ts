import { OrganizationPermissionReason, OrganizationRole } from '@pleey/domain/organization';
import type { ActionPermission } from '@pleey/domain/permissions';
import { vi } from 'vitest';
import type { WorkspaceAccess } from '../../application/ports/workspace-access.js';
import { ThemePermissionService } from '../../application/services/theme-permission-service.js';
import { ThemePermissionPolicy } from '../../domain/services/theme-permission-policy.js';

export class ThemePermissionFixtureFactory {
  create(role: OrganizationRole | null = OrganizationRole.MANAGER) {
    const resolveManagement = vi.fn<WorkspaceAccess['resolveManagement']>();
    if (role === null) resolveManagement.mockRejectedValue(new Error('ORGANIZATION_NOT_FOUND'));
    else
      resolveManagement.mockResolvedValue(
        role === OrganizationRole.MEMBER
          ? { allowed: false, reason: OrganizationPermissionReason.INSUFFICIENT_PERMISSIONS }
          : { allowed: true, reason: null },
      );
    const workspaceAccess = {
      resolveManagement,
      assertAllowed(permission: ActionPermission<OrganizationPermissionReason>) {
        if (!permission.allowed) throw new Error(permission.reason);
      },
    };
    return { workspaceAccess, permissions: new ThemePermissionService(workspaceAccess, new ThemePermissionPolicy()) };
  }
}
