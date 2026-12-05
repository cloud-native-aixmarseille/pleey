import type { DynamicModule, INestApplication, INestApplicationContext } from '@nestjs/common';
import type { AbstractHttpAdapter } from '@nestjs/core';
import type { AppEnvironment } from '@pleey/backend-configuration';
import type { CapabilityValues } from '@pleey/domain/capabilities';

export interface RuntimeDefinition {
  readonly module: DynamicModule;
  readonly isReady?: (context: INestApplicationContext) => boolean;
  readonly jobs?: { readonly requiredQueues: readonly string[]; readonly consume: boolean };
  readonly http?: {
    readonly bodyParser?: boolean;
    readonly adapter: AbstractHttpAdapter;
    readonly port: number;
    configure(application: INestApplication): void;
  };
}

export type RuntimeRecipe = (
  environment: AppEnvironment,
  capabilities: CapabilityValues,
  selectedRoles: readonly string[],
) => () => Promise<RuntimeDefinition>;

export const ProcessReadinessProvider = Symbol('ProcessReadiness');
export interface ProcessReadiness {
  isReady(): boolean;
}
