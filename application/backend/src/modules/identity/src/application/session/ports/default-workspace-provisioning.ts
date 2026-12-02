import type { UserId } from '@pleey/domain/identity';

export const DefaultWorkspaceProvisioningProvider = Symbol('DefaultWorkspaceProvisioning');

export interface DefaultWorkspaceProvisioning {
  ensure(userId: UserId): Promise<void>;
}
