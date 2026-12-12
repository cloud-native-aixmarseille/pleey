import type {
  WorkerDrain,
  WorkerDrainRequest,
  WorkerInstance,
  WorkerRemovalIntent,
} from '@pleey/backend-parties/lifecycle';

/** Native inventory references are transport details, never a replacement room registry. */
export interface NativeWorkerTarget {
  readonly reference: string;
  readonly name: string;
  readonly address: string | null;
  readonly removal: WorkerRemovalIntent;
}
export abstract class NativeFleetPlatform {
  abstract list(): Promise<readonly NativeWorkerTarget[]>;
  abstract invoke(target: NativeWorkerTarget, command: readonly string[]): Promise<unknown>;
  abstract publishRoute(target: NativeWorkerTarget, worker: WorkerInstance): Promise<void>;
  abstract removeRoute(worker: WorkerInstance): Promise<void>;
  abstract prepareRemoval(target: NativeWorkerTarget, worker: WorkerInstance): Promise<WorkerDrainRequest | null>;
  abstract rearmRemoval(target: NativeWorkerTarget, worker: WorkerInstance): Promise<boolean>;
  abstract releaseRemoval(target: NativeWorkerTarget, worker: WorkerInstance, drain: WorkerDrain): Promise<void>;
  abstract watch(changed: () => void): Promise<void>;
  abstract stop(): Promise<void>;
}
