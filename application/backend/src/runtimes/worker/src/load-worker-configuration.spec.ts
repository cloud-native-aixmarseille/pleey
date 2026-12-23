import { createStartupCapabilitiesFixture } from '@pleey/backend-capabilities/testing';
import { AppEnvironment } from '@pleey/backend-configuration';
import { createAppEnvironmentFixture } from '@pleey/backend-configuration/testing';
import { IMPORT_FAILURE_QUEUE, IMPORT_MAINTENANCE_QUEUE, IMPORT_QUEUE } from '@pleey/backend-games/infrastructure';
import { Capability } from '@pleey/domain/capabilities';
import { describe, expect, it } from 'vitest';
import { workerConsumerQueues } from './composition/worker-runtime-module.js';
import { loadWorkerConfiguration } from './load-worker-configuration.js';
import { WorkerQueue } from './worker-queues.js';

describe('worker queue configuration', () => {
  it('refuses to derive autoscaling demand from unrecorded counts', () => {
    // Arrange
    const environment = new AppEnvironment({
      AUTOSCALING_METRICS_ENABLED: 'true',
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: 'http://metrics.test/v1/metrics',
      POD_NAMESPACE: 'installation',
      POD_NAME: 'consumer',
      WORKER_QUEUES: WorkerQueue.MAINTENANCE,
    });
    // Act + Assert
    expect(() => loadWorkerConfiguration(environment, createStartupCapabilitiesFixture().values)).toThrow(
      'persisted statistics',
    );
  });

  it('starts maintenance without SMTP, storage or processing when optional capabilities are disabled', () => {
    // Arrange + Act + Assert
    const configuration = loadWorkerConfiguration(new AppEnvironment({}), createStartupCapabilitiesFixture().values);
    expect(configuration).toMatchObject({
      queues: [WorkerQueue.MAINTENANCE],
      email: null,
      fileStorage: null,
      imports: null,
      mediaProcessing: null,
    });
  });

  it('selects only the requested pool even when other capabilities are enabled', () => {
    // Arrange + Act + Assert
    const environment = new AppEnvironment(
      createAppEnvironmentFixture({
        WORKER_QUEUES: WorkerQueue.IMPORTS,
        SMTP_HOST: undefined,
        MEDIA_PROCESSING_TIMEOUT_MS: undefined,
        IMPORT_CONCURRENCY: '3',
      }),
    );
    const capabilities = createStartupCapabilitiesFixture({
      [Capability.EMAIL]: true,
      [Capability.MEDIA]: true,
      [Capability.IMPORTS]: true,
    });
    const configuration = loadWorkerConfiguration(environment, capabilities.values);
    expect(configuration).toMatchObject({
      queues: [WorkerQueue.IMPORTS],
      imports: { concurrency: 3 },
      email: null,
      mediaProcessing: null,
      mediaCleanup: false,
    });
    expect(workerConsumerQueues(configuration)).toEqual([IMPORT_QUEUE, IMPORT_FAILURE_QUEUE, IMPORT_MAINTENANCE_QUEUE]);
  });

  it.each(['unknown', 'maintenance,maintenance', 'email', 'media,', ''])(
    'rejects invalid or disabled bindings: %s',
    (queues) => {
      // Arrange + Act + Assert
      expect(() =>
        loadWorkerConfiguration(
          new AppEnvironment({ WORKER_QUEUES: queues }),
          createStartupCapabilitiesFixture().values,
        ),
      ).toThrow('WORKER_QUEUES');
    },
  );

  it.each([
    ['MEDIA_PROCESSING_TIMEOUT_MS', '999'],
    ['MEDIA_PROCESSING_CONCURRENCY', '9'],
    ['MEDIA_PROCESSING_MEMORY_LIMIT_MB', '255'],
    ['IMPORT_CONCURRENCY', '9'],
    ['IMPORT_MAX_ITEMS', '10001'],
  ])('rejects an unsafe %s budget', (key, value) => {
    // Arrange + Act + Assert
    const environment = new AppEnvironment(createAppEnvironmentFixture({ [key]: value }));
    expect(() =>
      loadWorkerConfiguration(
        environment,
        createStartupCapabilitiesFixture({
          [Capability.MEDIA]: true,
          [Capability.IMPORTS]: true,
        }).values,
      ),
    ).toThrow(key);
  });
});
