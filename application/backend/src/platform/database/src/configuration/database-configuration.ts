import { AppConfigurationError, type AppEnvironment } from '@pleey/backend-configuration';
import type { DatabaseConfiguration } from '../database.js';

function readDatabaseConnectionString(environment: AppEnvironment): string {
  const connectionString = environment.getRequiredString('DATABASE_URL');
  try {
    const parsed = new URL(connectionString);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname || parsed.pathname.length < 2)
      throw new Error();
  } catch {
    throw new AppConfigurationError('DATABASE_URL must identify a PostgreSQL server and database');
  }
  return connectionString;
}

export function readDatabaseConfiguration(environment: AppEnvironment): DatabaseConfiguration {
  return {
    connectionString: readDatabaseConnectionString(environment),
    maxConnections: environment.has('DATABASE_MAX_CONNECTIONS')
      ? environment.getBoundedInteger('DATABASE_MAX_CONNECTIONS', 1, 100)
      : 10,
    connectionTimeoutMs: environment.has('DATABASE_CONNECTION_TIMEOUT_MS')
      ? environment.getBoundedInteger('DATABASE_CONNECTION_TIMEOUT_MS', 100, 30_000)
      : 5_000,
    statementTimeoutMs: environment.has('DATABASE_STATEMENT_TIMEOUT_MS')
      ? environment.getBoundedInteger('DATABASE_STATEMENT_TIMEOUT_MS', 100, 300_000)
      : 5_000,
  };
}
