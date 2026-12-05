import { type DynamicModule, Module } from '@nestjs/common';
import type { RuntimeDefinition } from '@pleey/backend-bootstrap/contracts';
import { type Database, getDrizzleToken } from '@pleey/backend-database/runtime';
import {
  DefaultWorkspaceProvisioningProvider,
  type ParticipationIdentityTransfer,
  ParticipationIdentityTransferProvider,
} from '@pleey/backend-identity/application';
import { AuthenticationModule, identityJobQueues } from '@pleey/backend-identity/infrastructure';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { MediaAccessIssuer } from '@pleey/backend-media/contracts';
import { MediaObjectStorage } from '@pleey/backend-media/domain';
import {
  DrizzleMediaAccessIssuer,
  MEDIA_STORAGE_CONFIG,
  S3MediaObjectStorage,
} from '@pleey/backend-media/infrastructure';
import { PARTY_RUNTIME_QUEUE, PgBossPartyIdentityDelivery } from '@pleey/backend-parties/infrastructure';
import { DefaultWorkspaceService } from '@pleey/backend-workspaces/application';
import { DrizzleDefaultWorkspacePersistence } from '@pleey/backend-workspaces/infrastructure';
import type { RealtimeApplicationConfiguration } from '../configuration/load-realtime-configuration.js';
import { RealtimeServer } from '../infrastructure/realtime-server.js';
import { RealtimeRuntimeModule } from './realtime-runtime-module.js';

@Module({})
class RealtimeMediaModule {}

export function createRealtimeRuntime(
  configuration: RealtimeApplicationConfiguration,
  sharedHttpResources: boolean,
): RuntimeDefinition {
  const imports: DynamicModule[] = [];
  if (!sharedHttpResources) {
    imports.push(
      AuthenticationModule.register(configuration.identity, {
        providers: [
          {
            provide: DefaultWorkspaceProvisioningProvider,
            inject: [getDrizzleToken()],
            useFactory: (database: Database) =>
              new DefaultWorkspaceService(new DrizzleDefaultWorkspacePersistence(database)),
          },
          {
            provide: ParticipationIdentityTransferProvider,
            inject: [PgBoss],
            useFactory: (jobs: PgBoss): ParticipationIdentityTransfer => {
              const delivery = new PgBossPartyIdentityDelivery(jobs);
              return { execute: (operation, signal) => delivery.transfer(operation, signal) };
            },
          },
        ],
      }),
    );
    if (configuration.mediaStorage)
      imports.push({
        module: RealtimeMediaModule,
        providers: [
          { provide: MEDIA_STORAGE_CONFIG, useValue: configuration.mediaStorage },
          S3MediaObjectStorage,
          DrizzleMediaAccessIssuer,
          { provide: MediaObjectStorage, useExisting: S3MediaObjectStorage },
          { provide: MediaAccessIssuer, useExisting: DrizzleMediaAccessIssuer },
        ],
        exports: [MediaAccessIssuer],
      });
  }
  return {
    module: RealtimeRuntimeModule.register(configuration.realtime, imports),
    jobs: { requiredQueues: [...identityJobQueues.map((queue) => queue.name), PARTY_RUNTIME_QUEUE], consume: true },
    isReady: (context) => context.get(RealtimeServer).isReady,
  };
}
