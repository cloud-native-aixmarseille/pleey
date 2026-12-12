import { Injectable } from '@nestjs/common';
import { WorkerLifecycleInspection } from '../ports/worker-lifecycle-inspection.js';

@Injectable()
export class InspectWorkerLifecycleUseCase {
  constructor(private readonly inspection: WorkerLifecycleInspection) {}
  execute(installationId: string, workerInstanceId: string) {
    return this.inspection.read(installationId, workerInstanceId);
  }
}
