import { open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { WorkerInstance } from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { ComposeFleetConfiguration, FleetRuntimeConfiguration } from '../../configuration/index.js';
import type { NativeWorkerTarget } from '../platform/native-fleet-platform.js';

export class FileWorkerRoutes {
  constructor(private readonly configuration: FleetRuntimeConfiguration & { platform: ComposeFleetConfiguration }) {}
  async publish(target: NativeWorkerTarget, worker: WorkerInstance): Promise<void> {
    if (!target.address) throw new OperationalError('WORKER_ADDRESS_UNAVAILABLE');
    const key = `pleey-${worker.installationId}-${worker.id}`;
    const prefix = `/realtime/workers/${worker.id}`;
    const origin = new URL(this.configuration.publicOrigin);
    const body = JSON.stringify({
      http: {
        routers: {
          [key]: {
            rule: `Host(\`${origin.hostname}\`) && PathPrefix(\`${prefix}\`)`,
            priority: 1000,
            service: key,
            middlewares: [key],
            ...(origin.protocol === 'https:' ? { tls: {} } : {}),
          },
        },
        services: {
          [key]: {
            loadBalancer: { servers: [{ url: `http://${target.address}:${this.configuration.realtimePort}` }] },
          },
        },
        middlewares: { [key]: { stripPrefix: { prefixes: [prefix] } } },
      },
    });
    // JSON is a YAML subset. Use a provider-supported extension for directory discovery.
    const file = join(this.configuration.platform.routesDirectory, `${key}.yaml`);
    if (
      (await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      })) === body
    )
      return;
    const temporary = `${file}.${crypto.randomUUID()}.pending`;
    const handle = await open(temporary, 'wx', 0o644);
    try {
      await handle.writeFile(body, 'utf8');
      await handle.sync();
      await handle.close();
      await rename(temporary, file);
      const directory = await open(this.configuration.platform.routesDirectory, 'r');
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    } finally {
      await handle.close();
      await rm(temporary, { force: true });
    }
  }
  async remove(worker: WorkerInstance): Promise<void> {
    await rm(join(this.configuration.platform.routesDirectory, `pleey-${worker.installationId}-${worker.id}.yaml`), {
      force: true,
    });
  }
}
