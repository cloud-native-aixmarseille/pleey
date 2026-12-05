import type { Database } from '@pleey/backend-database/runtime';
import { sql } from 'drizzle-orm';
import { type ConstructorOptions, fromDrizzle, PgBoss } from 'pg-boss';

export enum JobClientMode {
  PRODUCER = 'producer',
  WORKER = 'worker',
  MIGRATION = 'migration',
}

export interface JobClientOptions {
  readonly mode: JobClientMode;
  readonly instanceName: string;
}

/** Borrow the root database client. The database module remains its sole lifecycle owner. */
export function createJobClient(database: Database, options: JobClientOptions): PgBoss {
  return new PgBoss({
    ...jobClientConfiguration(options),
    backend: 'postgres',
    db: fromDrizzle(database, sql),
  });
}

export function jobClientConfiguration(options: JobClientOptions): ConstructorOptions {
  return {
    schema: 'pgboss',
    instanceName: options.instanceName,
    migrate: options.mode === JobClientMode.MIGRATION,
    supervise: options.mode === JobClientMode.WORKER,
    schedule: options.mode === JobClientMode.WORKER,
    registerInstance: options.mode !== JobClientMode.MIGRATION,
  };
}
