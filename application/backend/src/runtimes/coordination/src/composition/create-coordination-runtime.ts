import type { RuntimeDefinition } from '@pleey/backend-bootstrap/contracts';
import type { CoordinationRuntimeConfiguration } from '../configuration/index.js';
import { CoordinationWorker } from '../infrastructure/coordination-worker.js';
import { CoordinationRuntimeModule } from './coordination-runtime-module.js';

export function createCoordinationRuntime(configuration: CoordinationRuntimeConfiguration): RuntimeDefinition {
  return {
    module: CoordinationRuntimeModule.register(configuration),
    isReady: (context) => context.get(CoordinationWorker).isReady,
  };
}
