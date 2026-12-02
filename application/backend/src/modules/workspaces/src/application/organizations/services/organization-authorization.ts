import { Injectable } from '@nestjs/common';
import { createDomainError } from '@pleey/backend-primitives/errors';
import type { UserId } from '@pleey/domain/identity';
import { type OrganizationId, OrganizationPermissionReason } from '@pleey/domain/organization';
import type { ActionPermission } from '@pleey/domain/permissions';
import {
  ORGANIZATION_ERROR_DEFINITIONS,
  OrganizationErrorCode,
} from '../../../domain/organizations/enums/organization-error-code.enum.js';
import { OrganizationMembershipAccessService } from './organization-membership-access.service.js';

@Injectable()
export class OrganizationAuthorization {
  constructor(private readonly membership: OrganizationMembershipAccessService) {}

  async isMember(organizationId: OrganizationId, userId: UserId): Promise<boolean> {
    return (await this.membership.findMembership(organizationId, userId)) !== null;
  }

  async resolveManagement(
    organizationId: OrganizationId,
    userId: UserId,
  ): Promise<ActionPermission<OrganizationPermissionReason>> {
    const member = await this.membership.requireMembership(organizationId, userId);
    return member.hasManagementPrivileges()
      ? { allowed: true, reason: null }
      : { allowed: false, reason: OrganizationPermissionReason.INSUFFICIENT_PERMISSIONS };
  }

  assertAllowed(permission: ActionPermission<OrganizationPermissionReason>, context: Record<string, unknown>): void {
    if (permission.allowed) return;
    const codes: Record<OrganizationPermissionReason, OrganizationErrorCode> = {
      [OrganizationPermissionReason.UNAVAILABLE]: OrganizationErrorCode.INSUFFICIENT_PERMISSIONS,
      [OrganizationPermissionReason.NOT_A_MEMBER]: OrganizationErrorCode.NOT_A_MEMBER,
      [OrganizationPermissionReason.INSUFFICIENT_PERMISSIONS]: OrganizationErrorCode.INSUFFICIENT_PERMISSIONS,
      [OrganizationPermissionReason.CANNOT_REMOVE_LAST_OWNER]: OrganizationErrorCode.CANNOT_REMOVE_LAST_OWNER,
    };
    throw createDomainError(ORGANIZATION_ERROR_DEFINITIONS[codes[permission.reason]], context);
  }
}
