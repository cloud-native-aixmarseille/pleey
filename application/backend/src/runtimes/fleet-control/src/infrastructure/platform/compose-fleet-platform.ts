import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { type WorkerDrain, type WorkerInstance, WorkerRemovalIntent } from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import type { ComposeFleetConfiguration, FleetRuntimeConfiguration } from '../../configuration/index.js';
import { FileWorkerRoutes } from '../routing/file-worker-routes.js';
import { NativeFleetPlatform, type NativeWorkerTarget } from './native-fleet-platform.js';

const containerSchema = z.object({
  Id: z.string().regex(/^[a-f0-9]{64}$/),
  Name: z.string(),
  Config: z.object({ Labels: z.record(z.string(), z.string()).nullable() }),
  State: z.object({ Running: z.boolean() }),
  NetworkSettings: z.object({ Networks: z.record(z.string(), z.object({ IPAddress: z.ipv4().or(z.literal('')) })) }),
});
const execute = promisify(execFile);

export class ComposeFleetPlatform extends NativeFleetPlatform {
  private watching?: ChildProcess;
  private readonly stopping = new AbortController();
  constructor(
    private readonly configuration: FleetRuntimeConfiguration & { platform: ComposeFleetConfiguration },
    private readonly routes: FileWorkerRoutes,
  ) {
    super();
  }
  private async docker(args: readonly string[], timeout = 10000): Promise<string> {
    try {
      const result = await execute('docker', ['--host', 'unix:///var/run/docker.sock', ...args], {
        timeout,
        signal: this.stopping.signal,
        maxBuffer: 2 * 1024 * 1024,
        encoding: 'utf8',
      });
      return result.stdout;
    } catch {
      throw new OperationalError('COMPOSE_CONTROL_UNAVAILABLE');
    }
  }
  async list(): Promise<readonly NativeWorkerTarget[]> {
    const ids = (
      await this.docker([
        'ps',
        '--no-trunc',
        '--quiet',
        '--filter',
        `label=com.docker.compose.project=${this.configuration.platform.project}`,
        '--filter',
        'label=com.docker.compose.service=backend-realtime',
      ])
    )
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!ids.length) return [];
    if (ids.some((id) => !/^[a-f0-9]{64}$/.test(id))) throw new OperationalError('INVALID_CONTAINER_INVENTORY');
    const containers = z.array(containerSchema).parse(JSON.parse(await this.docker(['inspect', ...ids])));
    if (containers.length !== ids.length) throw new OperationalError('INCOMPLETE_CONTAINER_INVENTORY');
    return containers
      .filter((container) => container.State.Running)
      .map((container) => {
        if (
          container.Config.Labels?.['com.docker.compose.project'] !== this.configuration.platform.project ||
          container.Config.Labels?.['com.docker.compose.service'] !== 'backend-realtime'
        )
          throw new OperationalError('CONTAINER_SCOPE_CHANGED');
        return {
          reference: container.Id,
          name: container.Name.replace(/^\//, ''),
          address: container.NetworkSettings.Networks[this.configuration.platform.network]?.IPAddress || null,
          removal: WorkerRemovalIntent.UNSPECIFIED,
        };
      });
  }
  async invoke(target: NativeWorkerTarget, command: readonly string[]): Promise<unknown> {
    if (!/^[a-f0-9]{64}$/.test(target.reference)) throw new OperationalError('INVALID_CONTAINER_TARGET');
    const [current] = z.array(containerSchema).parse(JSON.parse(await this.docker(['inspect', target.reference])));
    if (
      current?.Id !== target.reference ||
      !current.State.Running ||
      current.Config.Labels?.['com.docker.compose.project'] !== this.configuration.platform.project ||
      current.Config.Labels?.['com.docker.compose.service'] !== 'backend-realtime'
    )
      throw new OperationalError('STALE_CONTAINER_TARGET');
    return JSON.parse(await this.docker(['exec', target.reference, ...command], 20000));
  }
  async publishRoute(target: NativeWorkerTarget, worker: WorkerInstance) {
    await this.routes.publish(target, worker);
  }
  async removeRoute(worker: WorkerInstance) {
    await this.routes.remove(worker);
  }
  async prepareRemoval(_target: NativeWorkerTarget, worker: WorkerInstance) {
    return {
      installationId: worker.installationId,
      workerInstanceId: worker.id,
      platformReference: worker.platformReference,
      expectedGeneration: worker.generation,
      operationId: worker.drainId ?? uuidv7(),
    };
  }
  async rearmRemoval(): Promise<boolean> {
    return true;
  }
  async releaseRemoval(_target: NativeWorkerTarget, _worker: WorkerInstance, _drain: WorkerDrain): Promise<void> {
    // Compose's pre_stop caller checks the durable completed receipt; this adapter never kills containers.
  }
  async watch(changed: () => void): Promise<void> {
    if (this.watching && this.watching.exitCode === null && this.watching.signalCode === null) return;
    if (this.stopping.signal.aborted) return;
    const child = spawn(
      'docker',
      [
        '--host',
        'unix:///var/run/docker.sock',
        'events',
        '--filter',
        'type=container',
        '--filter',
        `label=com.docker.compose.project=${this.configuration.platform.project}`,
        '--filter',
        'label=com.docker.compose.service=backend-realtime',
        // Native exec and healthcheck events are caused by our own inspections.
        // Watching them would recursively trigger reconciliation on an unchanged fleet.
        ...['start', 'die', 'destroy', 'pause', 'unpause'].flatMap((event) => ['--filter', `event=${event}`]),
        '--format',
        '{{json .}}',
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], signal: this.stopping.signal },
    );
    this.watching = child;
    child.stdout?.on('data', changed);
    child.on('error', () => changed());
    child.once('exit', changed);
    await once(child, 'spawn');
  }
  async stop(): Promise<void> {
    const child = this.watching;
    const exited = child && child.exitCode === null && child.signalCode === null ? once(child, 'exit') : undefined;
    this.stopping.abort();
    await exited;
  }
}
