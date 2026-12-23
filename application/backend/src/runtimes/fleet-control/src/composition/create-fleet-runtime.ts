import type { INestApplication } from '@nestjs/common';
import { NodeAdapter } from '@nestjs/platform-node';
import {
  type ProcessReadiness,
  ProcessReadinessProvider,
  type RuntimeDefinition,
} from '@pleey/backend-bootstrap/contracts';
import { COORDINATION_START_QUEUE } from '@pleey/backend-parties/infrastructure';
import type { FleetRuntimeConfiguration } from '../configuration/index.js';
import { FleetReconciliationRunner } from '../infrastructure/fleet-reconciliation-runner.js';
import { FleetErrorFilter } from '../presentation/fleet-error-filter.js';
import { FleetRuntimeModule } from './fleet-runtime-module.js';

export function createFleetRuntime(configuration: FleetRuntimeConfiguration): RuntimeDefinition {
  const adapter = new NodeAdapter({ trustProxy: false });
  return {
    module: FleetRuntimeModule.register(configuration),
    jobs: { requiredQueues: [COORDINATION_START_QUEUE], consume: false },
    isReady: (context) => context.get(FleetReconciliationRunner).isReady,
    http: {
      adapter,
      port: configuration.port,
      bodyParser: false,
      configure(application: INestApplication) {
        adapter.useBodyParser('json', false, { limit: '8kb' });
        application.useGlobalFilters(new FleetErrorFilter());
        adapter.get('/healthz', (_request, response) => adapter.reply(response, { status: 'ok' }, 200));
        adapter.get('/ready', (_request, response) => {
          const ready = application.get<ProcessReadiness>(ProcessReadinessProvider).isReady();
          adapter.reply(response, { status: ready ? 'ok' : 'error' }, ready ? 200 : 503);
        });
      },
    },
  };
}
