import { Injectable } from '@nestjs/common';
import type { WorkerDrainRequest } from '../../../domain/lifecycle/entities/worker-drain.js';
import { WorkerDrainPersistence } from '../ports/worker-drain-persistence.js';
import { WorkerLifecycleControl } from '../ports/worker-lifecycle-control.js';

@Injectable()
export class CancelWorkerDrainUseCase {
  constructor(
    private readonly persistence: WorkerDrainPersistence,
    private readonly control: WorkerLifecycleControl,
  ) {}
  async execute(request: WorkerDrainRequest) {
    const operation = await this.persistence.cancel(request);
    // The target reconciles the committed generation; a failed reply cannot undo cancellation.
    await this.control.reconcileAdmission(request);
    return operation;
  }
}
