import { AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConfiguration } from '@pleey/backend-database/configuration';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';
import { createDatabase } from '@pleey/backend-database/runtime';
import { deployDatabase } from './deploy-database.js';

async function main(): Promise<void> {
  const [operation = 'deploy', ...arguments_] = process.argv.slice(2);
  if (!['deploy', 'restore', 'status'].includes(operation) || arguments_.length)
    throw new Error('Use deploy, restore or status.');
  const environment = new AppEnvironment();
  const configuration = readDatabaseConfiguration(environment);
  const migrationConfiguration = {
    ...configuration,
    statementTimeoutMs: environment.has('DATABASE_STATEMENT_TIMEOUT_MS') ? configuration.statementTimeoutMs : 120_000,
  };
  const cancellation = new AbortController();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    cancellation.abort();
    deadline ??= setTimeout(() => {
      process.stderr.write('Migration termination exceeded its time budget.\n');
      process.exit(1);
    }, 30_000);
    deadline.unref();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    if (operation !== 'status')
      await deployDatabase(migrationConfiguration, cancellation.signal, { restore: operation === 'restore' });
    else {
      const database = createDatabase(configuration);
      try {
        await new DatabaseReadiness(database).wait({ timeoutMs: 10_000, signal: cancellation.signal });
      } finally {
        await database.$client.end();
      }
    }
  } finally {
    clearTimeout(deadline);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

void main().catch(() => {
  process.stderr.write('Database migration command failed. Check availability, provenance and unfinished parties.\n');
  process.exitCode = 1;
});
