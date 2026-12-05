import { drizzle as postgres } from 'drizzle-orm/node-postgres';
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
