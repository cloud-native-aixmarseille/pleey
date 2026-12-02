import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@pleey/domain/identity';
import type { OrganizationId } from '@pleey/domain/organization';
import type { ThemePermissions } from '@pleey/domain/theme';
import { ThemePermissionPolicy } from '../../domain/services/theme-permission-policy.js';
import { type WorkspaceAccess, WorkspaceAccessProvider } from '../ports/workspace-access.js';

@Injectable()
export class ThemePermissionService {
  constructor(
    @Inject(WorkspaceAccessProvider) private readonly workspaceAccess: WorkspaceAccess,
    private readonly policy: ThemePermissionPolicy,
  ) {}

  async resolve(organizationId: OrganizationId, userId: UserId): Promise<ThemePermissions> {
    return this.policy.resolve(await this.workspaceAccess.resolveManagement(organizationId, userId));
  }

  async assertCan(
    organizationId: OrganizationId,
    userId: UserId,
    action: keyof ThemePermissions,
  ): Promise<ThemePermissions> {
    const permissions = await this.resolve(organizationId, userId);
    this.workspaceAccess.assertAllowed(permissions[action], { organizationId, userId, action });
    return permissions;
  }
}
