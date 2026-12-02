import process from 'node:process';
import { ExpressAdapter } from '@nestjs/platform-express';
import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { createAppEnvironmentFixture } from '@pleey/backend-configuration/testing';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { RuntimeDefinition } from './runtime-definition.js';
import { startServingProcess } from './start-serving-process.js';

const dependencies = vi.hoisted(() => ({
  initialize: vi.fn(),
  shutdown: vi.fn(),
  wait: vi.fn(),
  create: vi.fn(),
}));
vi.mock('@pleey/backend-telemetry/sdk', () => ({
  initializeOpenTelemetry: dependencies.initialize,
  shutdownOpenTelemetry: dependencies.shutdown,
}));
vi.mock('@pleey/backend-telemetry/logger', () => ({ OtelLoggerService: class {} }));
vi.mock('@pleey/backend-database/readiness', () => ({
  DatabaseReadiness: class {
    wait = dependencies.wait;
  },
}));
vi.mock('@pleey/backend-database/migrations', () => ({ readBundledMigrations: () => [] }));
vi.mock('@nestjs/core', () => ({ NestFactory: { create: dependencies.create } }));

describe('serving-process lifecycle', () => {
  it('rejects invalid role selection before opening resources', async () => {
    // Arrange
    vi.resetAllMocks();
    const environment = new AppEnvironment(createAppEnvironmentFixture({ PLEEY_RUNTIME_ROLES: 'unknown' }));
    const recipe = vi.fn();

    // Act + Assert
    await expect(startServingProcess({ http: recipe }, environment)).rejects.toThrow(AppConfigurationError);
    expect(recipe).not.toHaveBeenCalled();
    expect(dependencies.initialize).not.toHaveBeenCalled();
  });

  it('settles application work before flushing telemetry and closes only once', async () => {
    // Arrange
    vi.resetAllMocks();
    const events: string[] = [];
    dependencies.initialize.mockImplementation(async () => {
      events.push('telemetry-start');
    });
    dependencies.wait.mockImplementation(async () => {
      events.push('schema-ready');
    });
    dependencies.shutdown.mockImplementation(async () => {
      events.push('telemetry-stop');
    });
    dependencies.create.mockResolvedValue({
      listen: async () => {
        events.push('listen');
      },
      close: async () => {
        events.push('settled');
      },
    });
    const environment = new AppEnvironment(createAppEnvironmentFixture());
    const recipe = () => async () => {
      events.push('runtime-loaded');
      return {
        module: { module: class Runtime {} },
        http: { adapter: new ExpressAdapter(), port: 3001, configure: () => {} },
      } satisfies RuntimeDefinition;
    };
    const listeners = process.listenerCount('SIGTERM');
    const runtime = await startServingProcess({ http: recipe }, environment);
    onTestFinished(() => runtime.close());

    // Act
    await Promise.all([runtime.close(), runtime.close()]);

    // Assert
    expect(events).toEqual([
      'telemetry-start',
      'schema-ready',
      'runtime-loaded',
      'listen',
      'settled',
      'telemetry-stop',
    ]);
    expect(process.listenerCount('SIGTERM')).toBe(listeners);
  });

  it('cleans up an initialized application when opening its listener fails', async () => {
    // Arrange
    vi.resetAllMocks();
    const events: string[] = [];
    const failure = new Error('address already in use');
    dependencies.create.mockResolvedValue({
      listen: async () => {
        throw failure;
      },
      close: async () => {
        events.push('application-closed');
      },
    });
    dependencies.shutdown.mockImplementation(async () => {
      events.push('telemetry-stopped');
    });
    const environment = new AppEnvironment(createAppEnvironmentFixture());
    const recipe = () => async () =>
      ({
        module: { module: class Runtime {} },
        http: { adapter: new ExpressAdapter(), port: 3001, configure: () => {} },
      }) satisfies RuntimeDefinition;
    const listeners = process.listenerCount('SIGTERM');

    // Act + Assert
    await expect(startServingProcess({ http: recipe }, environment)).rejects.toBe(failure);
    expect(events).toEqual(['application-closed', 'telemetry-stopped']);
    expect(process.listenerCount('SIGTERM')).toBe(listeners);
  });

  it('cancels schema waiting on termination without loading the runtime', async () => {
    // Arrange
    vi.resetAllMocks();
    let reportWaiting: () => void = () => {};
    const waiting = new Promise<void>((resolve) => {
      reportWaiting = resolve;
    });
    dependencies.wait.mockImplementation(({ signal }: { signal: AbortSignal }) => {
      reportWaiting();
      return new Promise<void>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });
    const load = vi.fn();
    const listeners = process.listeners('SIGTERM');
    const pending = startServingProcess({ http: () => load }, new AppEnvironment(createAppEnvironmentFixture()));
    const result = expect(pending).rejects.toThrow();
    await waiting;
    const terminate = process.listeners('SIGTERM').find((listener) => !listeners.includes(listener));

    // Act
    terminate?.('SIGTERM');
    await result;

    // Assert
    expect(load).not.toHaveBeenCalled();
    expect(dependencies.shutdown).toHaveBeenCalledOnce();
    expect(process.listeners('SIGTERM')).toEqual(listeners);
  });
});
