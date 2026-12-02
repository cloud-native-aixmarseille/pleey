import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConnectionString } from '@pleey/backend-database/configuration';
import { TelemetryConfiguration } from '@pleey/backend-telemetry/configuration';
import { initializeOpenTelemetry, shutdownOpenTelemetry } from '@pleey/backend-telemetry/sdk';
import type { RuntimeRecipe } from './runtime-definition.js';

const STARTUP_TIMEOUT_MS = 120_000;
const SHUTDOWN_TIMEOUT_MS = 30_000;

export async function startServingProcess(
  recipes: Readonly<Record<string, RuntimeRecipe>>,
  environment = new AppEnvironment(),
): Promise<{ close(): Promise<void> }> {
  const selected = (environment.getOptionalString('PLEEY_RUNTIME_ROLES') ?? Object.keys(recipes).join(','))
    .split(',')
    .map((role) => role.trim());
  if (selected.length !== 1 || !Object.hasOwn(recipes, selected[0])) {
    throw new AppConfigurationError('PLEEY_RUNTIME_ROLES must select the single serving role available in this image');
  }
  // Validate every setting before telemetry, database access or runtime loading.
  const loadRuntime = recipes[selected[0]](environment);
  const connectionString = readDatabaseConnectionString(environment);
  const telemetry = new TelemetryConfiguration(environment).read();
  const startup = new AbortController();
  let application: INestApplication | undefined;
  let started = false;
  let closing: Promise<void> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  const armDeadline = () => {
    deadline ??= setTimeout(() => {
      process.stderr.write('Backend shutdown exceeded its time budget.\n');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    deadline.unref();
  };
  const close = (): Promise<void> => {
    armDeadline();
    closing ??= (async () => {
      try {
        await application?.close();
      } finally {
        try {
          await shutdownOpenTelemetry();
        } finally {
          process.off('SIGINT', stop);
          process.off('SIGTERM', stop);
          clearTimeout(deadline);
        }
      }
    })();
    return closing;
  };
  const stop = () => {
    startup.abort();
    armDeadline();
    if (started)
      void close().catch(() => {
        process.stderr.write('Backend shutdown failed.\n');
        process.exitCode = 1;
      });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  try {
    await initializeOpenTelemetry(telemetry);
    startup.signal.throwIfAborted();
    const { DatabaseReadiness } = await import('@pleey/backend-database/readiness');
    const { readBundledMigrations } = await import('@pleey/backend-database/migrations');
    await new DatabaseReadiness().wait({
      connectionString,
      timeoutMs: STARTUP_TIMEOUT_MS,
      signal: startup.signal,
      expectedMigrations: readBundledMigrations(),
    });
    startup.signal.throwIfAborted();
    const runtime = await loadRuntime();
    const { NestFactory } = await import('@nestjs/core');
    const { OtelLoggerService } = await import('@pleey/backend-telemetry/logger');
    startup.signal.throwIfAborted();
    application = await NestFactory.create(runtime.module, runtime.http.adapter, {
      abortOnError: false,
      logger: new OtelLoggerService(),
      routeConflictPolicy: { duplicate: 'error', shadow: 'warn' },
      routeResolutionStrategy: 'specificity',
    });
    runtime.http.configure(application);
    startup.signal.throwIfAborted();
    await application.listen(runtime.http.port);
    startup.signal.throwIfAborted();
    started = true;
    return { close };
  } catch (error) {
    try {
      await close();
    } catch {
      process.stderr.write('Backend startup cleanup failed.\n');
    }
    throw error;
  }
}

export function launchServingProcess(recipes: Readonly<Record<string, RuntimeRecipe>>): void {
  void startServingProcess(recipes).catch((error: unknown) => {
    if (error instanceof AppConfigurationError) process.stderr.write(`Configuration error: ${error.message}\n`);
    process.stderr.write('Backend startup failed. Check configuration and database schema compatibility.\n');
    process.exitCode = 1;
  });
}
