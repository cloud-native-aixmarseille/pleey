import type { RuntimeDefinition } from '@pleey/backend-bootstrap/contracts';
import { FILE_STAGING_CLEANUP_QUEUE } from '@pleey/backend-file-storage/infrastructure';
import { IMPORT_FAILURE_QUEUE, IMPORT_MAINTENANCE_QUEUE, IMPORT_QUEUE } from '@pleey/backend-games/infrastructure';
import { identityJobQueues } from '@pleey/backend-identity/infrastructure';
import { DATABASE_MAINTENANCE_QUEUE } from '@pleey/backend-jobs/runtime';
import { mediaJobQueues } from '@pleey/backend-media/infrastructure';
import { COORDINATION_START_QUEUE, PARTY_RUNTIME_QUEUE } from '@pleey/backend-parties/infrastructure';
import { type WorkerRuntimeConfiguration, WorkerRuntimeModule } from './worker-runtime-module.js';

export function createWorkerRuntime(
  configuration: WorkerRuntimeConfiguration,
  sharedHttpTranslations: boolean,
): RuntimeDefinition {
  return {
    module: WorkerRuntimeModule.register(configuration, [], { sharedHttpTranslations }),
    jobs: {
      requiredQueues: [
        ...(configuration.coordination ? [COORDINATION_START_QUEUE] : []),
        ...identityJobQueues.map((queue) => queue.name),
        PARTY_RUNTIME_QUEUE,
        ...(configuration.imports ? [IMPORT_QUEUE, IMPORT_FAILURE_QUEUE, IMPORT_MAINTENANCE_QUEUE] : []),
        DATABASE_MAINTENANCE_QUEUE,
        ...(configuration.fileStorage ? [FILE_STAGING_CLEANUP_QUEUE] : []),
        ...(configuration.mediaProcessing ? mediaJobQueues.map((queue) => queue.name) : []),
      ],
      consume: true,
    },
  };
}
