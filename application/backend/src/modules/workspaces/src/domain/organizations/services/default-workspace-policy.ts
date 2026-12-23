import { OrganizationRole } from '@pleey/domain/organization';
import { InsufficientPermissionsError } from '../errors/insufficient-permissions.error.js';

export interface DefaultWorkspaceFacts {
  readonly registeredAccount: boolean;
  readonly hasOrganization: boolean;
  readonly hasProject: boolean;
}

export class DefaultWorkspacePolicy {
  plan(facts: DefaultWorkspaceFacts) {
    if (!facts.registeredAccount) throw new InsufficientPermissionsError({ operation: 'provisionDefaultWorkspace' });
    return {
      createOrganization: !facts.hasOrganization,
      createProject: !facts.hasOrganization || !facts.hasProject,
      role: OrganizationRole.OWNER,
    };
  }
}
