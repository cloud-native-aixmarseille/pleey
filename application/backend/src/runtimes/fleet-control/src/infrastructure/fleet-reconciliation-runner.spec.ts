import { OperationalError } from '@pleey/backend-primitives/errors';
import { describe, expect, it } from 'vitest';
import { FleetReconciliationFixture } from '../test-utils/fleet-reconciliation.fixture.js';

describe('FleetReconciliationRunner', () => {
  it('reconciles platform changes received during an unfinished inspection without another scheduled tick', async () => {
    // Arrange
    const fixture = new FleetReconciliationFixture();
    const inspection = Promise.withResolvers<void>();
    fixture.fleet.execute.mockReturnValueOnce(inspection.promise);

    // Act
    const initial = fixture.runner.reconcile();
    const changed = fixture.platform.watch.mock.calls[0][0];
    changed();
    changed();
    inspection.resolve();
    await initial;

    // Assert
    try {
      await expect.poll(() => fixture.fleet.execute.mock.calls.length, { timeout: 1000 }).toBe(2);
    } finally {
      await fixture.runner.onModuleDestroy();
    }
  });

  it('starts recovery despite watch failure and a blocked platform inspection', async () => {
    // Arrange
    const fixture = new FleetReconciliationFixture();
    const inspection = Promise.withResolvers<void>();
    fixture.platform.watch.mockRejectedValue(new OperationalError('WATCH_UNAVAILABLE'));
    fixture.fleet.execute.mockReturnValue(inspection.promise);

    // Act + Assert
    const run = fixture.runner.reconcile();
    const failed = expect(run).rejects.toThrow('WATCH_UNAVAILABLE');
    try {
      await expect.poll(() => fixture.parties.execute.mock.calls.length, { timeout: 1000 }).toBe(1);
    } finally {
      inspection.resolve();
      await failed;
      await fixture.runner.onModuleDestroy();
    }
  });

  it('leaves failed inspections to native retry scheduling even when a watch event arrives', async () => {
    // Arrange: a failed native watch reports an event while inventory also fails.
    const fixture = new FleetReconciliationFixture();
    const inspection = Promise.withResolvers<void>();
    fixture.fleet.execute.mockReturnValueOnce(inspection.promise);
    const run = fixture.runner.reconcile();
    const failure = expect(run).rejects.toThrow('INVENTORY_UNAVAILABLE');
    fixture.platform.watch.mock.calls[0][0]();
    inspection.reject(new OperationalError('INVENTORY_UNAVAILABLE'));

    // Act + Assert: immediate event-driven retries would bypass the engine's backoff.
    try {
      await failure;
      expect(fixture.fleet.execute).toHaveBeenCalledTimes(1);
    } finally {
      await fixture.runner.onModuleDestroy();
    }
  });
});
