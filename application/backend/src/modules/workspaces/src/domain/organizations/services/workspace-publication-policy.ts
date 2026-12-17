import { ProjectNotFoundError } from '../../projects/errors/index.js';
import type { OrganizationMember } from '../entities/organization-member.js';
export class WorkspacePublicationPolicy {
  resolve(activeOrganization: boolean, registeredAccount: boolean, member: OrganizationMember | null) {
    const allowed = activeOrganization && registeredAccount && member !== null;
    return { allowed, managementAllowed: allowed && Boolean(member?.hasManagementPrivileges()) };
  }
  assertProjectAccess(allowed: boolean, projectId: string, userId: string): void {
    if (!allowed) throw new ProjectNotFoundError({ projectId, userId });
  }

  projectAllowed(
    organizationAllowed: boolean,
    organizationId: string,
    project: { readonly organizationId: string; readonly deletedAt: Date | null } | undefined,
  ): boolean {
    return organizationAllowed && Boolean(project && !project.deletedAt && project.organizationId === organizationId);
  }
}
