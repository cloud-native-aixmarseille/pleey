import { Module } from '@nestjs/common';
import { UserIdentifier } from '@pleey/backend-identity/api';
import { MediaMembershipPermissions } from '@pleey/backend-media/contracts';
import { OrganizationIdentifier } from '../application/shared/services/identifiers/organization-identifier.js';
import { OrganizationMemberIdentifier } from '../application/shared/services/identifiers/organization-member-identifier.js';
import { WorkspaceMediaMembershipPermissions } from '../infrastructure/organizations/workspace-media-membership-permissions.js';

@Module({
  providers: [
    UserIdentifier,
    OrganizationIdentifier,
    OrganizationMemberIdentifier,
    WorkspaceMediaMembershipPermissions,
    { provide: MediaMembershipPermissions, useExisting: WorkspaceMediaMembershipPermissions },
  ],
  exports: [MediaMembershipPermissions],
})
export class WorkspaceMediaPermissionsModule {}
