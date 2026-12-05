import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConfiguration } from '@pleey/backend-database/configuration';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';
import { createDatabase } from '@pleey/backend-database/runtime';
import { FileStorageConfiguration } from '@pleey/backend-file-storage/configuration';
import { createFileStorage } from '@pleey/backend-file-storage/infrastructure';
import { MediaOutputPolicy } from '@pleey/backend-media/contracts';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { SharpFfmpegMediaProcessor } from '@pleey/backend-worker/processing';
import { deployDatabase } from './composition/deploy-database.js';
import { UpgradeConfiguration } from './config/upgrade-configuration.js';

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
      await deployDatabase(migrationConfiguration, cancellation.signal, {
        restore: operation === 'restore',
        media: async () => ({
          storage: await createFileStorage(new FileStorageConfiguration(environment).read()),
          processor: new SharpFfmpegMediaProcessor(
            new UpgradeConfiguration(environment).readProcessing(),
            new MediaOutputPolicy(),
          ),
        }),
      });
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

void main().catch((error: unknown) => {
  if (error instanceof OperationalError) process.stderr.write(`Upgrade failure: ${error.operation}\n`);
  if (error instanceof AppConfigurationError) process.stderr.write(`Upgrade configuration: ${error.message}\n`);
  process.stderr.write(
    'Release upgrade failed. Check database provenance, unfinished parties and required durable media storage; activation remains blocked.\n',
  );
  process.exitCode = 1;
});
