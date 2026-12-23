import type { FleetControlConnectionConfiguration } from '@pleey/backend-configuration';
import {
  type CoordinationStart,
  type DrainCoordinationActivities,
  type WorkerDrain,
  WorkerDrainDeferral,
  WorkerDrainState,
} from '@pleey/backend-parties/lifecycle';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { ApplicationFailure } from '@temporalio/common';
import { z } from 'zod';

const drainSchema = z.object({
  id: z.uuid(),
  installationId: z.uuid(),
  workerInstanceId: z.uuid(),
  generation: z.number().int().positive(),
  state: z.enum(WorkerDrainState),
  cancellationRequested: z.boolean(),
  deferral: z.enum(WorkerDrainDeferral).nullable(),
});

export class FleetCoordinationActivities implements DrainCoordinationActivities {
  constructor(private readonly configuration: FleetControlConnectionConfiguration) {}
  async reconcileDrain(operation: CoordinationStart): Promise<WorkerDrain> {
    return drainSchema.parse(await this.post('/lifecycle/drains/reconcile', operation));
  }
  async reconcileTransfer(operation: CoordinationStart): Promise<void> {
    await this.post('/lifecycle/transfers/reconcile', operation);
  }
  async reconcileInstallation(installationId: string): Promise<void> {
    await this.post('/lifecycle/reconcile', { installationId });
  }
  private async post(path: string, input: unknown): Promise<unknown> {
    const response = await fetch(new URL(path, this.configuration.url), {
      method: 'POST',
      headers: { authorization: `Bearer ${this.configuration.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(45000),
      redirect: 'error',
    });
    // The fleet endpoint rejects malformed or obsolete-epoch requests before effects.
    // Retrying the identical request cannot make it valid in this installation.
    if (response.status === 400) throw ApplicationFailure.nonRetryable('FLEET_CONTROL_REQUEST_REJECTED');
    if (!response.ok) throw new OperationalError('FLEET_CONTROL_UNAVAILABLE');
    return response.json();
  }
}
