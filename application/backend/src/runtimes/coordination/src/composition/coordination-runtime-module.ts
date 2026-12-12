import { type DynamicModule, Module } from '@nestjs/common';
import {
  type CoordinationRuntimeConfiguration,
  CoordinationRuntimeConfigurationProvider,
} from '../configuration/index.js';
import { CoordinationDemandMetrics } from '../infrastructure/coordination-demand-metrics.js';
import { CoordinationWorker, CoordinationWorkflowBundleProvider } from '../infrastructure/coordination-worker.js';
import { FleetCoordinationActivities } from '../infrastructure/fleet-coordination-activities.js';

@Module({})
export class CoordinationRuntimeModule {
  static register(configuration: CoordinationRuntimeConfiguration): DynamicModule {
    return {
      module: CoordinationRuntimeModule,
      providers: [
        { provide: CoordinationRuntimeConfigurationProvider, useValue: configuration },
        {
          provide: CoordinationWorkflowBundleProvider,
          useValue: { codePath: join(__dirname, '../workflows/bundle.cjs') },
        },
        {
          provide: FleetCoordinationActivities,
          useFactory: () => new FleetCoordinationActivities(configuration.fleet),
        },
        CoordinationWorker,
        CoordinationDemandMetrics,
      ],
      exports: [CoordinationWorker],
    };
  }
}

import { join } from 'node:path';
