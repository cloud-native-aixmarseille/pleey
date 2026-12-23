import { AccountAccessPolicy } from '@pleey/backend-identity/contracts';
import { DrizzleAccountAccess } from '@pleey/backend-identity/persistence';
import { WorkspacePublicationPolicy } from '../../domain/organizations/services/workspace-publication-policy.js';
import { DrizzleWorkspacePublicationAccess } from '../../infrastructure/drizzle-workspace-publication-access.js';

export function createWorkspacePublicationAccess() {
  return new DrizzleWorkspacePublicationAccess(
    new DrizzleAccountAccess(new AccountAccessPolicy()),
    new WorkspacePublicationPolicy(),
  );
}
