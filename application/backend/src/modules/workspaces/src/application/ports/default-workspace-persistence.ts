import type { UserId } from '@pleey/domain/identity';
import type { PartySettings } from '@pleey/domain/party';
import type {
  DefaultWorkspaceFacts,
  DefaultWorkspacePolicy,
} from '../../domain/organizations/services/default-workspace-policy.js';

export const DefaultWorkspacePersistenceProvider = Symbol('DefaultWorkspacePersistence');

export interface DefaultWorkspacePersistence {
  ensure(
    userId: UserId,
    defaults: {
      readonly organizationName: string;
      readonly projectName: string;
      readonly partySettings: PartySettings;
    },
    decide: (facts: DefaultWorkspaceFacts) => ReturnType<DefaultWorkspacePolicy['plan']>,
  ): Promise<void>;
}
