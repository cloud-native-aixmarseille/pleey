import { WorkerInstancePersistence, WorkerLifecycleControl } from '@pleey/backend-parties/application';
import { WorkerControlAction, type WorkerDrainRequest } from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { NativeWorkerAccess } from './native-worker-access.js';
import { workerSettlementSchema } from './worker-control-codec.js';

export class PlatformWorkerControl extends WorkerLifecycleControl {
  constructor(
    private readonly access: NativeWorkerAccess,
    private readonly workers: WorkerInstancePersistence,
  ) {
    super();
  }
  async closeAdmission(request: WorkerDrainRequest) {
    await this.reconcileAdmission(request);
  }
  async reconcileAdmission(request: WorkerDrainRequest) {
    const worker = await this.workers.read(request.installationId, request.workerInstanceId);
    if (!worker || worker.platformReference !== request.platformReference)
      throw new OperationalError('STALE_WORKER_TARGET');
    const target = await this.access.target(worker);
    if (target)
      await this.access.platform.invoke(
        target,
        this.access.codec.command({
          action: WorkerControlAction.RECONCILE,
          installationId: request.installationId,
          workerInstanceId: request.workerInstanceId,
        }),
      );
  }
  async inspectSettlement(request: WorkerDrainRequest) {
    const worker = await this.workers.read(request.installationId, request.workerInstanceId);
    if (!worker || worker.platformReference !== request.platformReference)
      throw new OperationalError('STALE_WORKER_TARGET');
    const target = await this.access.target(worker);
    if (target)
      return workerSettlementSchema.parse(
        await this.access.platform.invoke(
          target,
          this.access.codec.command({
            action: WorkerControlAction.SETTLEMENT,
            installationId: request.installationId,
            workerInstanceId: request.workerInstanceId,
            operationId: request.operationId,
            generation: request.expectedGeneration,
          }),
        ),
      );
    return {
      workerInstanceId: worker.id,
      operationId: request.operationId,
      generation: request.expectedGeneration,
      residentRooms: 0,
      pendingSeats: 0,
      pendingMutations: 0,
      pendingPublications: 0,
      ownedParties: await this.workers.ownedParties(worker.id),
    };
  }
}
