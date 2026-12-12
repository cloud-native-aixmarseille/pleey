import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { ReconcilePartyLifecycleUseCase, ReconcileWorkerFleetUseCase } from '@pleey/backend-parties/application';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { NativeFleetPlatform } from './platform/native-fleet-platform.js';
import type { TemporalReconciliationSchedule } from './temporal-reconciliation-schedule.js';

@Injectable()
export class FleetReconciliationRunner implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(FleetReconciliationRunner.name);
  private current?: Promise<void>;
  private platformChanged = false;
  private stopping = false;
  private ready = false;
  constructor(
    readonly installationId: string,
    private readonly fleet: Pick<ReconcileWorkerFleetUseCase, 'execute'>,
    private readonly parties: Pick<ReconcilePartyLifecycleUseCase, 'execute'>,
    private readonly platform: Pick<NativeFleetPlatform, 'watch' | 'stop'>,
    private readonly schedule: Pick<TemporalReconciliationSchedule, 'start' | 'stop'>,
  ) {}
  get isReady() {
    return this.ready && !this.stopping;
  }
  async onApplicationBootstrap() {
    let stage = 'schedule';
    try {
      this.logger.log('FLEET_STARTUP stage=schedule');
      await this.schedule.start(this.installationId);
      stage = 'reconciliation';
      this.logger.log('FLEET_STARTUP stage=reconciliation');
      await this.reconcile();
      this.ready = true;
      this.logger.log('FLEET_STARTUP stage=ready');
    } catch (error) {
      this.logger.error(`FLEET_STARTUP_FAILED stage=${stage} reason=${this.failureReason(error)}`);
      await this.onModuleDestroy();
      throw error;
    }
  }
  reconcile(): Promise<void> {
    if (this.stopping) return Promise.reject(new Error('FLEET_CONTROL_STOPPING'));
    if (this.current) return this.current;
    let succeeded = false;
    this.current = this.execute()
      .then(() => {
        succeeded = true;
      })
      .finally(() => {
        this.current = undefined;
        // A watch error can itself report a change. Failed inspections must keep
        // the native workflow retry/schedule backoff instead of restarting in a loop.
        if (succeeded && this.platformChanged && !this.stopping) this.onPlatformChange();
      });
    return this.current;
  }
  private async execute() {
    this.platformChanged = false;
    // Platform watch/list failures must not starve durable crash-recovery requests.
    // Each use case still checks current evidence before applying its effects.
    const results = await Promise.allSettled([
      this.platform.watch(() => this.onPlatformChange()),
      this.fleet.execute(this.installationId),
      this.parties.execute(this.installationId),
    ]);
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  }
  private onPlatformChange() {
    if (this.stopping) return;
    this.platformChanged = true;
    if (!this.current)
      void this.reconcile().catch((error: unknown) =>
        this.logger.warn(`FLEET_RECONCILIATION_DEFERRED reason=${this.failureReason(error)}`),
      );
  }
  private failureReason(error: unknown): string {
    if (error instanceof OperationalError) return error.operation;
    if (error instanceof Error && error.name === 'TimeoutError') return 'DEPENDENCY_TIMEOUT';
    // Native SDK errors may contain credentials, request bodies or URLs.
    return 'DEPENDENCY_UNAVAILABLE';
  }
  async onModuleDestroy() {
    this.stopping = true;
    this.ready = false;
    try {
      await this.platform.stop();
    } finally {
      await this.current?.catch(() => {});
      await this.schedule.stop();
    }
  }
}
