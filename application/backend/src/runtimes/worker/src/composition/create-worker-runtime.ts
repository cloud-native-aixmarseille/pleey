import type { RuntimeDefinition } from '@pleey/backend-bootstrap/contracts';
import { PARTY_RUNTIME_QUEUE } from '@pleey/backend-parties/infrastructure';
import { type WorkerRuntimeConfiguration, WorkerRuntimeModule, workerConsumerQueues } from './worker-runtime-module.js';

export function createWorkerRuntime(
  configuration: WorkerRuntimeConfiguration,
  sharedHttpTranslations: boolean,
): RuntimeDefinition {
  return {
    module: WorkerRuntimeModule.register(configuration, [], { sharedHttpTranslations }),
    jobs: {
      requiredQueues: [...workerConsumerQueues(configuration), PARTY_RUNTIME_QUEUE],
      consume: true,
    },
  };
}
