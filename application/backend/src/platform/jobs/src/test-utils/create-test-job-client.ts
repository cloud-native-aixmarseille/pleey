import type { TestDatabase } from '@pleey/backend-database/testing';
import { fromPglite, PgBoss } from 'pg-boss';
import { createJobClient, type JobClientOptions, jobClientConfiguration } from '../create-job-client.js';

/** In-memory fixtures are excluded from production exports and image dependency graphs. */
export function createTestJobClient(database: TestDatabase, options: JobClientOptions): PgBoss {
  if ('connect' in database.$client) return createJobClient(database, options);
  return new PgBoss({ ...jobClientConfiguration(options), backend: 'pglite', db: fromPglite(database.$client) });
}
