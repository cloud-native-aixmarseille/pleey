import { Inject, Injectable } from '@nestjs/common';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { type UserId } from '@pleey/domain/identity';
import type { ActionPermission } from '@pleey/domain/permissions';
import type { OrganizationMember } from '../../../domain/organizations/entities/organization-member.js';
import {
  ORGANIZATION_ERROR_DEFINITIONS,
  OrganizationErrorCode,
} from '../../../domain/organizations/enums/organization-error-code.enum.js';
import type { Project, ProjectId } from '../../../domain/projects/entities/project.js';
import { PROJECT_ERROR_DEFINITIONS, ProjectErrorCode } from '../../../domain/projects/enums/project-error-code.enum.js';
import { CannotDeleteLastProjectError, ProjectNotFoundError } from '../../../domain/projects/errors/index.js';
import { ProjectPermissionPolicy } from '../../../domain/projects/services/project-permission-policy.js';
import type { ProjectPermissions } from '../../../domain/projects/value-objects/project-permissions.js';
import { OrganizationMembershipAccessService } from '../../organizations/services/organization-membership-access.service.js';

export type ProjectWithAccess = Project & { readonly permissions: ProjectPermissions };

@Injectable()
export class ProjectPermissionService {
  constructor(
    private readonly membershipAccess: OrganizationMembershipAccessService,
    @Inject(ProjectPermissionPolicy) private readonly policy: ProjectPermissionPolicy,
  ) {}

  async requireMembership(project: Project, userId: UserId): Promise<OrganizationMember> {
    const membership = await this.membershipAccess.findMembership(project.organizationId, userId);
    if (!membership) throw new ProjectNotFoundError({ projectId: project.id });
    return membership;
  }

  projectAccess(project: Project, membership: OrganizationMember, projectCount: number): ProjectWithAccess {
    return Object.assign(project, {
      permissions: this.policy.resolve(this.membershipAccess.permissions(membership).update, projectCount),
    });
  }

  assertAllowed(permission: ActionPermission<OrganizationErrorCode | ProjectErrorCode>, projectId: ProjectId): void {
    if (!permission.allowed) {
      if (permission.reason === ProjectErrorCode.CANNOT_DELETE_LAST_PROJECT)
        throw new CannotDeleteLastProjectError({ projectId });
      const definitions = { ...ORGANIZATION_ERROR_DEFINITIONS, ...PROJECT_ERROR_DEFINITIONS };
      throw createDomainError<OrganizationErrorCode | ProjectErrorCode>(definitions[permission.reason], { projectId });
    }
  }
}
