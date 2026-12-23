import type { WorkerInstance, WorkerInstanceIdentity } from '../../../domain/lifecycle/entities/worker-instance.js';

export abstract class WorkerInstancePersistence {
  abstract register(identity: WorkerInstanceIdentity): Promise<WorkerInstance>;
  abstract read(installationId: string, workerInstanceId: string): Promise<WorkerInstance | null>;
  /** Excludes settled retired history, following WorkerInstancePolicy.requiresReconciliation. */
  abstract listUnsettled(installationId: string): Promise<readonly WorkerInstance[]>;
  /** Called after complete native inventory proves loss/replacement and owned routes are removed. */
  abstract retire(installationId: string, workerInstanceId: string, generation: number): Promise<void>;
  abstract ownedParties(workerInstanceId: string): Promise<number>;
  abstract route(
    installationId: string,
    workerInstanceId: string,
    generation: number,
    ready: boolean,
  ): Promise<WorkerInstance>;
}
