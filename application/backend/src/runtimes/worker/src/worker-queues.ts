import { AppConfigurationError, type AppEnvironment } from '@pleey/backend-configuration';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';

/** Each binding owns its native work, failed-delivery and reconciliation queues together. */
export enum WorkerQueue {
  MAINTENANCE = 'maintenance',
  EMAIL = 'email',
  IMPORTS = 'imports',
  MEDIA = 'media',
}

export function readWorkerQueues(environment: AppEnvironment, capabilities: CapabilityValues): readonly WorkerQueue[] {
  const enabled = [
    WorkerQueue.MAINTENANCE,
    ...(capabilities[Capability.EMAIL] ? [WorkerQueue.EMAIL] : []),
    ...(capabilities[Capability.IMPORTS] ? [WorkerQueue.IMPORTS] : []),
    ...(capabilities[Capability.MEDIA] ? [WorkerQueue.MEDIA] : []),
  ];
  if (!environment.has('WORKER_QUEUES')) return enabled;
  const requested = environment
    .getRequiredString('WORKER_QUEUES')
    .split(',')
    .map((value) => value.trim());
  if (
    new Set(requested).size !== requested.length ||
    requested.some((value) => !enabled.includes(value as WorkerQueue))
  )
    throw new AppConfigurationError(
      'WORKER_QUEUES must contain unique enabled queue bindings: maintenance, email, imports, media',
    );
  return requested as WorkerQueue[];
}
