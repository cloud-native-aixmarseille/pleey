import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@pleey/domain/identity';
import { DEFAULT_PARTY_SETTINGS } from '@pleey/domain/party';
import { DefaultWorkspacePolicy } from '../../../domain/organizations/services/default-workspace-policy.js';
import {
  type DefaultWorkspacePersistence,
  DefaultWorkspacePersistenceProvider,
} from '../../ports/default-workspace-persistence.js';

@Injectable()
export class DefaultWorkspaceService {
  constructor(
    @Inject(DefaultWorkspacePersistenceProvider) private readonly persistence: DefaultWorkspacePersistence,
    private readonly policy: DefaultWorkspacePolicy,
  ) {}

  ensure(userId: UserId): Promise<void> {
    return this.persistence.ensure(
      userId,
      {
        organizationName: 'Default',
        projectName: 'Default',
        partySettings: DEFAULT_PARTY_SETTINGS,
      },
      (facts) => this.policy.plan(facts),
    );
  }
}
