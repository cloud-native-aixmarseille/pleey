import type { UserId } from '@pleey/domain/identity';
import type { DefaultWorkspaceProvisioning } from '../ports/default-workspace-provisioning.js';

export class InitializeAuthenticatedSessionUseCase {
  constructor(private readonly workspaces: DefaultWorkspaceProvisioning) {}

  async execute(userId: UserId, anonymous: boolean | null): Promise<void> {
    if (anonymous === false) await this.workspaces.ensure(userId);
  }
}
