import { BadRequestException, Body, Controller, Post, UseGuards } from '@nestjs/common';
import {
  BeginWorkerDrainUseCase,
  CancelWorkerDrainUseCase,
  InspectWorkerLifecycleUseCase,
  ReconcilePartyTransferUseCase,
  ReconcileWorkerDrainUseCase,
  type WorkerLifecycleSnapshot,
} from '@pleey/backend-parties/application';
import { CoordinationOperationKind } from '@pleey/backend-parties/lifecycle';
import { z } from 'zod';
import { FleetReconciliationRunner } from '../infrastructure/fleet-reconciliation-runner.js';
import { FleetAuthenticationGuard } from './fleet-authentication-guard.js';

const workerRequest = z.strictObject({
  installationId: z.uuid(),
  workerInstanceId: z.uuid(),
  platformReference: z.string().min(1).max(256),
  expectedGeneration: z.number().int().positive(),
  operationId: z.uuid(),
});
const operation = z.strictObject({
  version: z.literal(1),
  kind: z.enum(CoordinationOperationKind),
  installationId: z.uuid(),
  operationId: z.uuid(),
});

@Controller('lifecycle')
@UseGuards(FleetAuthenticationGuard)
export class FleetLifecycleController {
  constructor(
    private readonly runner: FleetReconciliationRunner,
    private readonly begin: BeginWorkerDrainUseCase,
    private readonly cancel: CancelWorkerDrainUseCase,
    private readonly inspect: InspectWorkerLifecycleUseCase,
    private readonly drain: ReconcileWorkerDrainUseCase,
    private readonly transfer: ReconcilePartyTransferUseCase,
  ) {}
  private parse<T extends { installationId: string }>(schema: z.ZodType<T>, input: unknown): T {
    const parsed = schema.safeParse(input);
    if (!parsed.success || parsed.data.installationId !== this.runner.installationId) throw new BadRequestException();
    return parsed.data;
  }
  @Post('reconcile')
  async reconcile(@Body() input: unknown) {
    this.parse(z.strictObject({ installationId: z.uuid() }), input);
    await this.runner.reconcile();
    return { accepted: true };
  }
  @Post('drains/begin')
  async beginDrain(@Body() input: unknown) {
    return this.begin.execute(this.parse(workerRequest, input));
  }
  @Post('drains/cancel')
  async cancelDrain(@Body() input: unknown) {
    return this.cancel.execute(this.parse(workerRequest, input));
  }
  @Post('workers/inspect')
  async inspectWorker(@Body() input: unknown): Promise<WorkerLifecycleSnapshot | null> {
    const request = this.parse(z.strictObject({ installationId: z.uuid(), workerInstanceId: z.uuid() }), input);
    return this.inspect.execute(request.installationId, request.workerInstanceId);
  }
  @Post('drains/reconcile')
  async reconcileDrain(@Body() input: unknown) {
    const request = this.parse(operation, input);
    if (request.kind !== CoordinationOperationKind.DRAIN) throw new BadRequestException();
    return this.drain.executeOperation(request);
  }
  @Post('transfers/reconcile')
  async reconcileTransfer(@Body() input: unknown) {
    const request = this.parse(operation, input);
    if (request.kind !== CoordinationOperationKind.TRANSFER) throw new BadRequestException();
    await this.transfer.execute(request);
    return { accepted: true };
  }
}
