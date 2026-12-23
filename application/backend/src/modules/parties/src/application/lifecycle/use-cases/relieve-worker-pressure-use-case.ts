import { Injectable } from '@nestjs/common';
import type { FleetCapacity } from '../../../domain/lifecycle/entities/worker-instance.js';
import {
  type WorkerPressureObservation,
  WorkerPressurePolicy,
} from '../../../domain/lifecycle/services/worker-pressure-policy.js';
import { WorkerPressurePersistence } from '../ports/worker-pressure-persistence.js';

@Injectable()
export class RelieveWorkerPressureUseCase {
  private observations = new Map<string, WorkerPressureObservation>();
  constructor(
    private readonly policy: WorkerPressurePolicy,
    private readonly persistence: WorkerPressurePersistence,
  ) {}

  async execute(installationId: string, fleet: FleetCapacity | null): Promise<void> {
    const { observations, sources } = this.policy.observe(fleet, this.observations);
    this.observations = observations;
    if (fleet && sources.length) await this.persistence.request(installationId, fleet, sources);
  }
}
