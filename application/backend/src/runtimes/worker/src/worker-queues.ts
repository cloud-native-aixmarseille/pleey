import { AppConfigurationError, type AppEnvironment } from '@pleey/backend-configuration';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';

/** Each binding owns its native work, failed-delivery and reconciliation queues together. */
export enum WorkerQueue {
  MAINTENANCE = 'maintenance',
  EMAIL = 'email',
  IMPORTS = 'imports',
  MEDIA = 'media',
  COORDINATION = 'coordination',
}

export function readWorkerQueues(environment: AppEnvironment, capabilities: CapabilityValues): readonly WorkerQueue[] {
  const enabled = [
    WorkerQueue.MAINTENANCE,
    ...(capabilities[Capability.EMAIL] ? [WorkerQueue.EMAIL] : []),
    ...(capabilities[Capability.IMPORTS] ? [WorkerQueue.IMPORTS] : []),
    ...(capabilities[Capability.MEDIA] ? [WorkerQueue.MEDIA] : []),
  ];
  if (!environment.has('WORKER_QUEUES')) return enabled;
  if (capabilities[Capability.DISTRIBUTED_PARTIES]) enabled.push(WorkerQueue.COORDINATION);
  const requested = environment
    .getRequiredString('WORKER_QUEUES')
    .split(',')
    .map((value) => value.trim());
  if (
    new Set(requested).size !== requested.length ||
    requested.some((value) => !enabled.includes(value as WorkerQueue)) ||
    (requested.includes(WorkerQueue.COORDINATION) && requested.length !== 1)
  )
    throw new AppConfigurationError(
      'WORKER_QUEUES must contain unique enabled queue bindings; coordination requires a dedicated pool',
    );
  return requested as WorkerQueue[];
}
