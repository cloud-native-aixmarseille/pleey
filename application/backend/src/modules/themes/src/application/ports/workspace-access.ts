import type { UserId } from '@pleey/domain/identity';
import type { OrganizationId, OrganizationPermissionReason } from '@pleey/domain/organization';
import type { ActionPermission } from '@pleey/domain/permissions';

export const WorkspaceAccessProvider = Symbol('ThemeWorkspaceAccess');
export interface WorkspaceAccess {
  resolveManagement(
    organizationId: OrganizationId,
    userId: UserId,
  ): Promise<ActionPermission<OrganizationPermissionReason>>;
  assertAllowed(permission: ActionPermission<OrganizationPermissionReason>, context: Record<string, unknown>): void;
}
