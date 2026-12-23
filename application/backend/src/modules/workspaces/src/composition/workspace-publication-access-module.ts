import { Module } from '@nestjs/common';
import { IdentityAccessModule } from '@pleey/backend-identity/persistence';
import { WorkspacePublicationPolicy } from '../domain/organizations/services/workspace-publication-policy.js';
import { DrizzleWorkspacePublicationAccess } from '../infrastructure/drizzle-workspace-publication-access.js';
@Module({
  imports: [IdentityAccessModule],
  providers: [WorkspacePublicationPolicy, DrizzleWorkspacePublicationAccess],
  exports: [DrizzleWorkspacePublicationAccess],
})
export class WorkspacePublicationAccessModule {}
