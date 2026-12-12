import { WorkerPlatform } from '@pleey/backend-parties/application';
import {
  type ObservedPlatformWorker,
  type WorkerCapacity,
  WorkerControlAction,
  type WorkerDrain,
  type WorkerInstance,
  type WorkerInstanceIdentity,
  type WorkerPlatformSnapshot,
} from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { NativeWorkerAccess } from './native-worker-access.js';
import { workerSchema } from './worker-control-codec.js';

export class PlatformWorkerAdapter extends WorkerPlatform {
  constructor(private readonly access: NativeWorkerAccess) {
    super();
  }
  async inspect(installationId: string): Promise<WorkerPlatformSnapshot> {
    const observedAtMs = Date.now();
    const targets = await this.access.platform.list();
    const workers: ObservedPlatformWorker[] = [];
    const capacities: WorkerCapacity[] = [];
    for (const target of targets) {
      const observation = await this.access.observe(target, installationId).catch(() => null);
      if (observation?.worker)
        capacities.push({
          workerInstanceId: observation.workerInstanceId,
          generation: observation.worker.generation,
          ...observation.statistics,
        });
      workers.push({
        platformReference: target.reference,
        removal: target.removal,
        identity: observation
          ? {
              id: observation.workerInstanceId,
              installationId,
              platformReference: target.reference,
              processId: observation.processId,
              publicAddress: observation.publicAddress,
              releaseId: observation.releaseId,
            }
          : null,
      });
    }
    return {
      complete: true,
      workers,
      capacity: { observedAtMs, complete: capacities.length === targets.length, workers: capacities },
    };
  }
  async bind(identity: WorkerInstanceIdentity) {
    const target = await this.access.target(identity);
    if (!target) throw new OperationalError('WORKER_TARGET_UNAVAILABLE');
    return workerSchema.parse(
      await this.access.platform.invoke(
        target,
        this.access.codec.command({
          action: WorkerControlAction.BIND,
          installationId: identity.installationId,
          workerInstanceId: identity.id,
          platformReference: identity.platformReference,
        }),
      ),
    );
  }
  async publishRoute(worker: WorkerInstance) {
    const target = await this.access.target(worker);
    if (!target) return false;
    await this.access.platform.publishRoute(target, worker);
    return this.access.probe(worker);
  }
  async removeRoute(worker: WorkerInstance) {
    await this.access.platform.removeRoute(worker);
  }
  async synchronize(worker: WorkerInstance, ready: boolean) {
    // The command checks installation, runtime incarnation and generation at the
    // receiver. Repeating inspection here adds a process launch without closing
    // the race between inspection and execution. Native invoke still checks the
    // exact Pod UID/container ID before dispatch.
    const target = (await this.access.platform.list()).find(
      (candidate) => candidate.reference === worker.platformReference,
    );
    if (!target) throw new OperationalError('WORKER_TARGET_UNAVAILABLE');
    await this.access.platform.invoke(
      target,
      this.access.codec.command({
        action: WorkerControlAction.ROUTE,
        installationId: worker.installationId,
        workerInstanceId: worker.id,
        generation: worker.generation,
        ready,
      }),
    );
  }
  async prepareRemoval(worker: WorkerInstance) {
    const target = await this.access.target(worker);
    return target ? this.access.platform.prepareRemoval(target, worker) : null;
  }
  async rearmRemoval(worker: WorkerInstance) {
    const target = await this.access.target(worker);
    return target ? this.access.platform.rearmRemoval(target, worker) : false;
  }
  async releaseRemoval(worker: WorkerInstance, drain: WorkerDrain) {
    const target = await this.access.target(worker);
    if (target) await this.access.platform.releaseRemoval(target, worker, drain);
  }
}
