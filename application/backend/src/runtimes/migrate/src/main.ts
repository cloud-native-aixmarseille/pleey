import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConnectionString } from '@pleey/backend-database/configuration';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';

async function migrate(): Promise<void> {
  const [operation = 'deploy', ...arguments_] = process.argv.slice(2);
  if (!['deploy', 'status', 'resolve'].includes(operation)) {
    throw new Error('Use the native Prisma deploy, status or resolve operation.');
  }
  const startup = new AbortController();
  const cancelStartup = () => startup.abort();
  process.once('SIGINT', cancelStartup);
  process.once('SIGTERM', cancelStartup);
  try {
    await new DatabaseReadiness().wait({
      connectionString: readDatabaseConnectionString(new AppEnvironment()),
      timeoutMs: 120_000,
      signal: startup.signal,
    });
  } finally {
    process.off('SIGINT', cancelStartup);
    process.off('SIGTERM', cancelStartup);
  }

  // Prisma owns migration history and serialization. No application replica migrates.
  const prismaPackage = require('prisma/package.json') as { bin: { prisma: string } };
  const executable = join(dirname(require.resolve('prisma/package.json')), prismaPackage.bin.prisma);
  const migration = spawn(
    process.execPath,
    [executable, 'migrate', operation, ...arguments_, '--config', join(__dirname, 'configuration/prisma.config.js')],
    { stdio: 'inherit' },
  );
  const interrupt = () => migration.kill('SIGINT');
  const terminate = () => migration.kill('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  migration.on('error', () => {
    process.stderr.write('Unable to start the database migration command.\n');
    process.exitCode = 1;
  });
  migration.on('close', (code) => {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
    process.exitCode = code ?? 1;
  });
}

migrate().catch(() => {
  process.stderr.write('Migration startup failed. Check database availability and credentials.\n');
  process.exit(1);
});
