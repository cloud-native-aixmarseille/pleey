import type { WorkerDrain, WorkerDrainRequest } from '../../../domain/lifecycle/entities/worker-drain.js';
import type {
  FleetCapacity,
  WorkerInstance,
  WorkerInstanceIdentity,
} from '../../../domain/lifecycle/entities/worker-instance.js';

export enum WorkerRemovalIntent {
  UNSPECIFIED = 'UNSPECIFIED',
  REQUESTED = 'REQUESTED',
  CANCELED = 'CANCELED',
}
export interface ObservedPlatformWorker {
  readonly platformReference: string;
  readonly identity: WorkerInstanceIdentity | null;
  readonly removal: WorkerRemovalIntent;
}
export interface WorkerPlatformSnapshot {
  readonly complete: boolean;
  readonly workers: readonly ObservedPlatformWorker[];
  readonly capacity: FleetCapacity;
}

/** The fleet use case's platform needs; native object shapes and credentials stay in adapters. */
export abstract class WorkerPlatform {
  abstract inspect(installationId: string): Promise<WorkerPlatformSnapshot>;
  abstract bind(identity: WorkerInstanceIdentity): Promise<WorkerInstance>;
  abstract publishRoute(worker: WorkerInstance): Promise<boolean>;
  abstract removeRoute(worker: WorkerInstance): Promise<void>;
  abstract synchronize(worker: WorkerInstance, routeReady: boolean): Promise<void>;
  abstract prepareRemoval(worker: WorkerInstance): Promise<WorkerDrainRequest | null>;
  abstract rearmRemoval(worker: WorkerInstance): Promise<boolean>;
  abstract releaseRemoval(worker: WorkerInstance, drain: WorkerDrain): Promise<void>;
}
