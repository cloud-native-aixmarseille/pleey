import process from 'node:process';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { createAppEnvironmentFixture } from '@pleey/backend-configuration/testing';
import { Capability } from '@pleey/domain/capabilities';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { RuntimeDefinition } from './runtime-definition.js';
import { startServingProcess } from './start-serving-process.js';

const dependencies = vi.hoisted(() => ({
  initialize: vi.fn(),
  shutdown: vi.fn(),
  wait: vi.fn(),
  create: vi.fn(),
  prepare: undefined as undefined | ((database: unknown) => Promise<void>),
  closeCapabilities: vi.fn(),
  end: vi.fn(),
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
vi.mock('@pleey/backend-database/runtime', () => ({
  registerDatabase: (_configuration: unknown, prepare: (database: unknown) => Promise<void>) => {
    dependencies.prepare = prepare;
    return { module: class Database {} };
  },
}));
vi.mock('@pleey/backend-capabilities/infrastructure', () => ({
  resolveCapabilities: async () => ({
    values: {
      [Capability.EMAIL]: false,
      [Capability.MEDIA]: false,
      [Capability.IMPORTS]: false,
      [Capability.CAPTCHA]: false,
      [Capability.DISTRIBUTED_PARTIES]: false,
    },
  }),
  closeCapabilityProvider: dependencies.closeCapabilities,
  CapabilityModule: { register: () => ({ module: class Capabilities {} }) },
}));
vi.mock('@nestjs/core', () => ({ NestFactory: { create: dependencies.create } }));

function recipe(events: string[] = []) {
  return () => async (): Promise<RuntimeDefinition> => {
    events.push('runtime-loaded');
    return {
      module: { module: class Runtime {} },
      http: { adapter: new NodeAdapter(), port: 3001, configure: () => {} },
    };
  };
}

describe('serving-process lifecycle', () => {
  it.each(['unknown', 'http,http'])('rejects invalid role selection %s before opening resources', async (roles) => {
    // Arrange
    vi.resetAllMocks();
    const environment = new AppEnvironment(createAppEnvironmentFixture({ PLEEY_RUNTIME_ROLES: roles }));
    const load = vi.fn();
    // Act + Assert
    await expect(startServingProcess({ http: load }, environment)).rejects.toThrow(AppConfigurationError);
    expect(load).not.toHaveBeenCalled();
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
    dependencies.create.mockImplementation(async () => {
      await dependencies.prepare?.({ $client: { ended: true } });
      return {
        listen: async () => {
          events.push('listen');
        },
        close: async () => {
          events.push('settled');
        },
      };
    });
    const listeners = process.listenerCount('SIGTERM');
    const runtime = await startServingProcess(
      { http: recipe(events) },
      new AppEnvironment(createAppEnvironmentFixture()),
    );
    onTestFinished(() => runtime.close());
    // Act
    await Promise.all([runtime.close(), runtime.close()]);
    // Assert
    expect(events).toEqual([
      'telemetry-start',
      'runtime-loaded',
      'schema-ready',
      'listen',
      'settled',
      'telemetry-stop',
    ]);
    expect(dependencies.closeCapabilities).toHaveBeenCalledOnce();
    expect(process.listenerCount('SIGTERM')).toBe(listeners);
  });

  it('closes the ready database if Nest cannot return a constructed application', async () => {
    // Arrange
    vi.resetAllMocks();
    const failure = new Error('provider construction failed');
    dependencies.create.mockImplementation(async () => {
      await dependencies.prepare?.({ $client: { ending: false, ended: false, end: dependencies.end } });
      throw failure;
    });
    // Act + Assert
    await expect(
      startServingProcess({ http: recipe() }, new AppEnvironment(createAppEnvironmentFixture())),
    ).rejects.toBe(failure);
    expect(dependencies.end).toHaveBeenCalledOnce();
    expect(dependencies.closeCapabilities).toHaveBeenCalledOnce();
  });

  it('closes an initialized application when opening its listener fails', async () => {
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
    const listeners = process.listenerCount('SIGTERM');
    // Act + Assert
    await expect(
      startServingProcess({ http: recipe() }, new AppEnvironment(createAppEnvironmentFixture())),
    ).rejects.toBe(failure);
    expect(events).toEqual(['application-closed', 'telemetry-stopped']);
    expect(process.listenerCount('SIGTERM')).toBe(listeners);
  });

  it('cancels schema waiting on termination before opening a listener', async () => {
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
    const listen = vi.fn();
    dependencies.create.mockImplementation(async () => {
      await dependencies.prepare?.({ $client: { ended: true } });
      return { listen };
    });
    const listeners = process.listeners('SIGTERM');
    const pending = startServingProcess({ http: recipe() }, new AppEnvironment(createAppEnvironmentFixture()));
    const result = expect(pending).rejects.toThrow();
    await waiting;
    const terminate = process.listeners('SIGTERM').find((listener) => !listeners.includes(listener));
    // Act
    terminate?.('SIGTERM');
    await result;
    // Assert
    expect(listen).not.toHaveBeenCalled();
    expect(dependencies.shutdown).toHaveBeenCalledOnce();
    expect(process.listeners('SIGTERM')).toEqual(listeners);
  });
});
