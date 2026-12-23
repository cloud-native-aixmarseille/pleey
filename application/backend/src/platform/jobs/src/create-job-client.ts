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
  readonly persistQueueStats?: boolean;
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
    // Let a short-lived migrator reclaim the next native background check after a restart.
    ...(options.mode === JobClientMode.MIGRATION ? { bamIntervalSeconds: 10 } : {}),
    supervise: options.mode === JobClientMode.WORKER,
    // All supervisors compete for the same database-wide monitor pass, including
    // realtime and fixed pools. The winner must persist the counts it claims.
    ...(options.mode === JobClientMode.WORKER && options.persistQueueStats
      ? {
          persistQueueStats: true,
          queueStatRetentionDays: 1,
          superviseIntervalSeconds: 5,
          monitorIntervalSeconds: 10,
        }
      : {}),
    schedule: options.mode === JobClientMode.WORKER,
    registerInstance: options.mode !== JobClientMode.MIGRATION,
  };
}
