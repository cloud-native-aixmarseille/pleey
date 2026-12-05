import type { RuntimeDefinition } from '@pleey/backend-bootstrap/contracts';
import { identityJobQueues } from '@pleey/backend-identity/infrastructure';
import { DATABASE_MAINTENANCE_QUEUE } from '@pleey/backend-jobs/runtime';
import { mediaJobQueues } from '@pleey/backend-media/infrastructure';
import { PARTY_RUNTIME_QUEUE } from '@pleey/backend-parties/infrastructure';
import { type WorkerRuntimeConfiguration, WorkerRuntimeModule } from './worker-runtime-module.js';

export function createWorkerRuntime(
  configuration: WorkerRuntimeConfiguration,
  sharedHttpTranslations: boolean,
): RuntimeDefinition {
  return {
    module: WorkerRuntimeModule.register(configuration, [], { sharedHttpTranslations }),
    jobs: {
      requiredQueues: [
        ...identityJobQueues.map((queue) => queue.name),
        PARTY_RUNTIME_QUEUE,
        DATABASE_MAINTENANCE_QUEUE,
        ...(configuration.mediaStorage ? mediaJobQueues.map((queue) => queue.name) : []),
      ],
      consume: true,
    },
  };
}
