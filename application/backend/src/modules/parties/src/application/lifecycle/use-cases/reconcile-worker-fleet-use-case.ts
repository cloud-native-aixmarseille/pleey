import { Injectable } from '@nestjs/common';
import { WorkerAdmissionState } from '../../../domain/lifecycle/enums/worker-admission-state.js';
import { WorkerDrainState } from '../../../domain/lifecycle/enums/worker-drain-state.js';
import { WorkerInstancePolicy } from '../../../domain/lifecycle/services/worker-instance-policy.js';
import { WorkerInstancePersistence } from '../ports/worker-instance-persistence.js';
import { WorkerPlatform, WorkerRemovalIntent } from '../ports/worker-platform.js';
import { BeginWorkerDrainUseCase } from './begin-worker-drain-use-case.js';
import { CancelWorkerDrainUseCase } from './cancel-worker-drain-use-case.js';
import { ReconcileWorkerDrainUseCase } from './reconcile-worker-drain-use-case.js';
import { RelieveWorkerPressureUseCase } from './relieve-worker-pressure-use-case.js';

@Injectable()
export class ReconcileWorkerFleetUseCase {
  constructor(
    private readonly platform: WorkerPlatform,
    private readonly workers: WorkerInstancePersistence,
    private readonly begin: BeginWorkerDrainUseCase,
    private readonly cancel: CancelWorkerDrainUseCase,
    private readonly reconcile: ReconcileWorkerDrainUseCase,
    private readonly policy: WorkerInstancePolicy,
    private readonly pressure: RelieveWorkerPressureUseCase,
  ) {}

  async execute(installationId: string): Promise<void> {
    const observed = await this.platform.inspect(installationId).catch(async (error: unknown) => {
      await this.pressure.execute(installationId, null);
      throw error;
    });
    if (!observed.complete) {
      await this.pressure.execute(installationId, null);
      return;
    }
    for (const actual of observed.workers) {
      if (!actual.identity) continue;
      const registered = await this.workers.read(installationId, actual.identity.id);
      // A current native observation already refreshed a registered runtime. Bind only its first incarnation;
      // the owner policy still checks every immutable identity field before reuse.
      let worker = registered
        ? this.policy.register(actual.identity, registered)
        : await this.platform.bind(actual.identity);
      if (actual.removal === WorkerRemovalIntent.CANCELED && worker.drainId) {
        // Fence the old native gate before reopening application admission under a new generation.
        if (!(await this.platform.rearmRemoval(worker))) continue;
        await this.cancel.execute({
          installationId,
          workerInstanceId: worker.id,
          platformReference: worker.platformReference,
          operationId: worker.drainId,
          expectedGeneration: worker.generation,
        });
        const current = await this.workers.read(installationId, worker.id);
        if (!current) continue;
        worker = current;
      }
      if (worker.admission !== WorkerAdmissionState.RETIRED) {
        const ready = await this.platform.publishRoute(worker);
        await this.platform.synchronize(worker, ready);
      }
      if (actual.removal === WorkerRemovalIntent.REQUESTED) {
        const request = await this.platform.prepareRemoval(worker);
        if (!request) continue;
        await this.begin.execute(request);
        const drain = await this.reconcile.execute(request);
        if (drain.state === WorkerDrainState.COMPLETED) await this.platform.releaseRemoval(worker, drain);
      }
    }
    for (const known of await this.workers.listUnsettled(installationId)) {
      const actual = observed.workers.find((worker) => worker.platformReference === known.platformReference);
      // An unreachable extant process is uncertainty. A different observed incarnation proves replacement.
      if (actual && (!actual.identity || actual.identity.id === known.id)) continue;
      await this.platform.removeRoute(known);
      // Retire only after removal succeeds, so a failed route deletion remains retryable.
      await this.workers.retire(installationId, known.id, known.generation);
    }
    await this.pressure.execute(installationId, observed.capacity);
  }
}
