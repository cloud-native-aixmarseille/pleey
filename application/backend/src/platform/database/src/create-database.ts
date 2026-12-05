import { drizzle as postgres } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import type { DatabaseConfiguration, PostgresDatabase } from './database.js';
import * as relations from './relations.js';
import * as tables from './schema.js';

export function createDatabase(configuration: DatabaseConfiguration): PostgresDatabase {
  const schema = { ...tables, ...relations };
  return postgres({
    connection: {
      connectionString: configuration.connectionString,
      max: configuration.maxConnections,
      connectionTimeoutMillis: configuration.connectionTimeoutMs,
      statement_timeout: configuration.statementTimeoutMs,
    },
    schema,
  });
}

/** Borrow an exclusively managed native connection; the caller retains its lifecycle. */
export function borrowDatabase(connection: PoolClient) {
  return postgres(connection, { schema: { ...tables, ...relations } });
}
