import type { DynamicModule, INestApplication } from '@nestjs/common';
import type { AbstractHttpAdapter } from '@nestjs/core';
import type { AppEnvironment } from '@pleey/backend-configuration';

export interface RuntimeDefinition {
  readonly module: DynamicModule;
  readonly http: {
    readonly adapter: AbstractHttpAdapter;
    readonly port: number;
    configure(application: INestApplication): void;
  };
}

export type RuntimeRecipe = (environment: AppEnvironment) => () => Promise<RuntimeDefinition>;
