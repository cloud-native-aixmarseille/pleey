import { AppConfigurationError, type AppEnvironment, CoordinationConfiguration } from '@pleey/backend-configuration';
import { FileStorageConfiguration } from '@pleey/backend-file-storage/configuration';
import { MediaConfiguration } from '@pleey/backend-media/configuration';
import { TelemetryConfiguration } from '@pleey/backend-telemetry/configuration';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';
import type { WorkerRuntimeConfiguration } from './composition/worker-runtime-module.js';
import type { WorkerMailConfiguration } from './worker-mail-configuration.js';
import { readWorkerQueues, WorkerQueue } from './worker-queues.js';

export function loadWorkerConfiguration(
  environment: AppEnvironment,
  capabilities: CapabilityValues,
): WorkerRuntimeConfiguration {
  const queues = readWorkerQueues(environment, capabilities);
  const identity = new TelemetryConfiguration(environment).readAutoscalingIdentity();
  if (
    identity &&
    (!environment.getBooleanOrDefault('WORKER_QUEUE_STATS_ENABLED', false) || !environment.has('WORKER_QUEUES'))
  )
    throw new AppConfigurationError('Worker autoscaling requires persisted statistics and explicit WORKER_QUEUES');
  const consumes = (queue: WorkerQueue) => queues.includes(queue);
  const storage =
    consumes(WorkerQueue.MEDIA) ||
    consumes(WorkerQueue.IMPORTS) ||
    (consumes(WorkerQueue.MAINTENANCE) && (capabilities[Capability.MEDIA] || capabilities[Capability.IMPORTS]));
  return {
    queues,
    autoscaling: identity && {
      ...identity,
      worker_pool: environment.getRequiredString('WORKER_POOL'),
      worker_bindings: environment.getRequiredString('WORKER_BINDINGS'),
    },
    coordination: consumes(WorkerQueue.COORDINATION)
      ? {
          connection: new CoordinationConfiguration(environment).read(),
          concurrency: environment.has('COORDINATION_RELAY_CONCURRENCY')
            ? environment.getBoundedInteger('COORDINATION_RELAY_CONCURRENCY', 1, 32)
            : 4,
        }
      : null,
    mediaCleanup: consumes(WorkerQueue.MAINTENANCE) && capabilities[Capability.MEDIA],
    fileStorage: storage ? new FileStorageConfiguration(environment).read() : null,
    imports: consumes(WorkerQueue.IMPORTS)
      ? {
          maximumBytes: environment.getBoundedInteger(
            'PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES',
            1,
            50 * 1024 * 1024,
          ),
          maximumItems: environment.has('IMPORT_MAX_ITEMS')
            ? environment.getBoundedInteger('IMPORT_MAX_ITEMS', 1, 10000)
            : 1000,
          concurrency: environment.has('IMPORT_CONCURRENCY')
            ? environment.getBoundedInteger('IMPORT_CONCURRENCY', 1, 8)
            : 1,
        }
      : null,
    email: consumes(WorkerQueue.EMAIL) ? readMailConfiguration(environment) : null,
    mailConcurrency:
      consumes(WorkerQueue.EMAIL) && environment.has('MAIL_CONCURRENCY')
        ? environment.getBoundedInteger('MAIL_CONCURRENCY', 1, 16)
        : 2,
    mediaProcessing: consumes(WorkerQueue.MEDIA) ? new MediaConfiguration(environment).readProcessing() : null,
  };
}

function readMailConfiguration(environment: AppEnvironment): WorkerMailConfiguration {
  let frontend: URL;
  try {
    frontend = new URL(environment.getRequiredString('FRONTEND_URL'));
  } catch {
    throw new AppConfigurationError('FRONTEND_URL must be an HTTP(S) origin');
  }
  if (
    !['http:', 'https:'].includes(frontend.protocol) ||
    frontend.username ||
    frontend.password ||
    frontend.pathname !== '/' ||
    frontend.search ||
    frontend.hash ||
    (environment.getBooleanOrDefault('FRONTEND_REQUIRE_HTTPS', true) && frontend.protocol !== 'https:')
  )
    throw new AppConfigurationError('FRONTEND_URL must be an allowed HTTP(S) origin');
  const from = environment.getRequiredString('SMTP_FROM');
  const host = environment.getRequiredString('SMTP_HOST');
  if (/[\r\n]/.test(from) || /[\s/@]/.test(host))
    throw new AppConfigurationError('SMTP_FROM and SMTP_HOST must be valid single-line settings');
  const user = environment.getOptionalString('SMTP_USER');
  const password = environment.getOptionalString('SMTP_PASSWORD');
  if (Boolean(user) !== Boolean(password))
    throw new AppConfigurationError('SMTP_USER and SMTP_PASSWORD must be configured together');
  return {
    frontendUrl: frontend.origin,
    from,
    smtp: {
      host,
      port: environment.has('SMTP_PORT') ? environment.getPort('SMTP_PORT') : 587,
      secure: environment.getBooleanOrDefault('SMTP_SECURE', false),
      requireTls: environment.getBooleanOrDefault('SMTP_REQUIRE_TLS', true),
      user,
      password,
    },
  };
}
