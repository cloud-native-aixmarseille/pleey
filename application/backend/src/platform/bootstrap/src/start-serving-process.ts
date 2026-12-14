import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NodeAdapter } from '@nestjs/platform-node';
import {
  CapabilityModule,
  closeCapabilityProvider,
  resolveCapabilities,
} from '@pleey/backend-capabilities/infrastructure';
import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConfiguration } from '@pleey/backend-database/configuration';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';
import { type PostgresDatabase, registerDatabase } from '@pleey/backend-database/runtime';
import { JobClientMode, JobModule } from '@pleey/backend-jobs/runtime';
import { TelemetryConfiguration } from '@pleey/backend-telemetry/configuration';
import { initializeOpenTelemetry, shutdownOpenTelemetry } from '@pleey/backend-telemetry/sdk';
import { sql } from 'drizzle-orm';
import { ProcessReadinessProvider, type RuntimeRecipe } from './runtime-definition.js';

const STARTUP_TIMEOUT_MS = 120_000;
const SHUTDOWN_TIMEOUT_MS = 30_000;

export async function startServingProcess(
  recipes: Readonly<Record<string, RuntimeRecipe>>,
  environment = new AppEnvironment(),
): Promise<{ close(): Promise<void> }> {
  const selected = (
    environment.has('PLEEY_RUNTIME_ROLES')
      ? environment.getRequiredString('PLEEY_RUNTIME_ROLES')
      : Object.keys(recipes).join(',')
  )
    .split(',')
    .map((role) => role.trim());
  if (
    selected.length === 0 ||
    new Set(selected).size !== selected.length ||
    selected.some((role) => !Object.hasOwn(recipes, role))
  ) {
    throw new AppConfigurationError('PLEEY_RUNTIME_ROLES must select distinct roles available in this image');
  }
  const databaseConfiguration = readDatabaseConfiguration(environment);
  const probePort = environment.has('PORT') ? environment.getPort('PORT') : 3000;
  const telemetry = new TelemetryConfiguration(environment).read();
  const persistQueueStats = environment.getBooleanOrDefault('WORKER_QUEUE_STATS_ENABLED', false);
  if (persistQueueStats && selected.length !== 1)
    throw new AppConfigurationError('Worker autoscaling requires separate serving processes');
  const startup = new AbortController();
  let database: PostgresDatabase | undefined;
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
    started = false;
    armDeadline();
    closing ??= (async () => {
      try {
        await application?.close();
      } finally {
        try {
          // Native Drizzle closes on normal shutdown. This covers failure before Nest returns its context.
          if (database && !database.$client.ending && !database.$client.ended) await database.$client.end();
        } finally {
          try {
            await closeCapabilityProvider();
          } finally {
            try {
              await shutdownOpenTelemetry();
            } finally {
              process.off('SIGINT', stop);
              process.off('SIGTERM', stop);
              clearTimeout(deadline);
            }
          }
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
    const capabilities = await resolveCapabilities(environment);
    const loaders = selected.map((role) => recipes[role](environment, capabilities.values, selected));
    // All settings are validated before telemetry or database access and before loading role SDKs.
    await initializeOpenTelemetry(telemetry);
    startup.signal.throwIfAborted();
    const runtimes = await Promise.all(loaders.map((load) => load()));
    const http = runtimes.flatMap((runtime) => (runtime.http ? [runtime.http] : []));
    if (http.length > 1) throw new AppConfigurationError('Only one HTTP listener may be selected in a process');
    const queues = [...new Set(runtimes.flatMap((runtime) => runtime.jobs?.requiredQueues ?? []))];
    const readiness = {
      isReady: () => {
        const runningApplication = application;
        return (
          started &&
          !startup.signal.aborted &&
          runningApplication !== undefined &&
          runtimes.every((runtime) => !runtime.isReady || runtime.isReady(runningApplication))
        );
      },
    };
    const module = {
      module: class ServingProcessModule {},
      global: true,
      providers: [{ provide: ProcessReadinessProvider, useValue: readiness }],
      exports: [ProcessReadinessProvider],
      imports: [
        registerDatabase(databaseConfiguration, async (readyDatabase) => {
          await new DatabaseReadiness(readyDatabase).wait({ timeoutMs: STARTUP_TIMEOUT_MS, signal: startup.signal });
          database = readyDatabase;
        }),
        CapabilityModule.register(capabilities),
        ...(queues.length
          ? [
              JobModule.register({
                requiredQueues: queues,
                persistQueueStats,
                mode: runtimes.some((runtime) => runtime.jobs?.consume) ? JobClientMode.WORKER : JobClientMode.PRODUCER,
                instanceName: selected.join('-'),
              }),
            ]
          : []),
        ...runtimes.map((runtime) => runtime.module),
      ],
    };
    const { NestFactory } = await import('@nestjs/core');
    const { OtelLoggerService } = await import('@pleey/backend-telemetry/logger');
    startup.signal.throwIfAborted();
    const options = { abortOnError: false, logger: new OtelLoggerService() };
    const listener = http[0];
    const adapter = listener?.adapter ?? new NodeAdapter();
    // Standalone serving roles expose only private probes. Using create() retains the context
    // before initialization, so a failed consumer startup can still run native shutdown hooks.
    application = await NestFactory.create(module, adapter, {
      ...options,
      bodyParser: listener?.bodyParser ?? false,
      routeConflictPolicy: { duplicate: 'error', shadow: 'warn' },
      routeResolutionStrategy: 'specificity',
    });
    if (listener) listener.configure(application);
    else {
      adapter.get('/healthz', (_request, response) => adapter.reply(response, { status: 'ok' }, 200));
      adapter.get('/ready', async (_request, response) => {
        const currentDatabase = database;
        let ready = readiness.isReady() && currentDatabase !== undefined;
        if (ready && currentDatabase) {
          try {
            await currentDatabase.execute(sql`SELECT 1`);
          } catch {
            ready = false;
          }
        }
        adapter.reply(response, { status: ready ? 'ok' : 'error' }, ready ? 200 : 503);
      });
    }
    startup.signal.throwIfAborted();
    await application.listen(listener?.port ?? probePort);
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
