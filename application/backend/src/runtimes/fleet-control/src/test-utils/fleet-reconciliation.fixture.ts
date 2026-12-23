import type { ReconcilePartyLifecycleUseCase, ReconcileWorkerFleetUseCase } from '@pleey/backend-parties/application';
import { vi } from 'vitest';
import { FleetReconciliationRunner } from '../infrastructure/fleet-reconciliation-runner.js';
import type { NativeFleetPlatform } from '../infrastructure/platform/native-fleet-platform.js';
import type { TemporalReconciliationSchedule } from '../infrastructure/temporal-reconciliation-schedule.js';

export class FleetReconciliationFixture {
  readonly fleet = { execute: vi.fn<ReconcileWorkerFleetUseCase['execute']>().mockResolvedValue() };
  readonly parties = { execute: vi.fn<ReconcilePartyLifecycleUseCase['execute']>().mockResolvedValue() };
  readonly platform = {
    watch: vi.fn<NativeFleetPlatform['watch']>().mockResolvedValue(),
    stop: vi.fn<NativeFleetPlatform['stop']>().mockResolvedValue(),
  };
  readonly schedule = {
    start: vi.fn<TemporalReconciliationSchedule['start']>().mockResolvedValue(),
    stop: vi.fn<TemporalReconciliationSchedule['stop']>().mockResolvedValue(),
  };
  readonly runner = new FleetReconciliationRunner(
    'installation',
    this.fleet,
    this.parties,
    this.platform,
    this.schedule,
  );
}
