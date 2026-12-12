import type { WorkerInstanceIdentity } from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { FleetRuntimeConfiguration } from '../../configuration/index.js';
import { NativeFleetPlatform, type NativeWorkerTarget } from './native-fleet-platform.js';
import { WorkerControlCodec, workerObservationSchema } from './worker-control-codec.js';

export class NativeWorkerAccess {
  constructor(
    readonly platform: NativeFleetPlatform,
    readonly codec: WorkerControlCodec,
    private readonly configuration: FleetRuntimeConfiguration,
  ) {}
  async observe(target: NativeWorkerTarget, installationId: string) {
    const observation = workerObservationSchema.parse(await this.platform.invoke(target, this.codec.inspect()));
    if (
      observation.installationId !== installationId ||
      observation.publicAddress !==
        `${new URL(this.configuration.publicOrigin).host}/realtime/workers/${observation.workerInstanceId}` ||
      (observation.worker && observation.worker.platformReference !== target.reference)
    )
      throw new OperationalError('WORKER_IDENTITY_MISMATCH');
    return observation;
  }
  async target(identity: WorkerInstanceIdentity) {
    const target = (await this.platform.list()).find((target) => target.reference === identity.platformReference);
    if (!target) return null;
    const observation = await this.observe(target, identity.installationId);
    if (observation.workerInstanceId !== identity.id) return null;
    return target;
  }
  async probe(worker: WorkerInstanceIdentity): Promise<boolean> {
    const url = new URL(`/realtime/workers/${worker.id}/instance`, this.configuration.routeProbeOrigin);
    const publicOrigin = new URL(this.configuration.publicOrigin);
    // Fetch intentionally ignores Host overrides. Native HTTP preserves the public authority
    // while connecting through an installation's internal gateway address.
    return new Promise<boolean>((resolve) => {
      const request = (url.protocol === 'https:' ? httpsGet : httpGet)(
        url,
        {
          headers: { host: publicOrigin.host },
          ...(!isIP(publicOrigin.hostname) ? { servername: publicOrigin.hostname } : {}),
          signal: AbortSignal.timeout(2000),
        },
        (response) => {
          let body = '';
          response.setEncoding('utf8');
          response.on('error', () => resolve(false));
          response.on('data', (chunk: string) => {
            body += chunk;
            if (body.length > 1024) response.destroy(new Error('INVALID_WORKER_PROBE'));
          });
          response.on('end', () => {
            try {
              const value: unknown = JSON.parse(body);
              resolve(
                response.statusCode === 200 &&
                  Boolean(
                    value &&
                      typeof value === 'object' &&
                      'workerInstanceId' in value &&
                      value.workerInstanceId === worker.id,
                  ),
              );
            } catch {
              resolve(false);
            }
          });
        },
      );
      request.on('error', () => resolve(false));
    });
  }
}

import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { isIP } from 'node:net';
