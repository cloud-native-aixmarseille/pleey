import assert from 'node:assert/strict';
import { describe, expect, it, onTestFinished } from 'vitest';
import { TemporalScheduleFixture } from '../test-utils/temporal-schedule.fixture.js';

describe('TemporalReconciliationSchedule', () => {
  it.skipIf(!process.env.PLEEY_TEST_TEMPORAL_ADDRESS)(
    'updates the existing native schedule after restore and preserves an explicit pause',
    async () => {
      // Arrange: native schedule identity/update semantics are the restore boundary under test.
      const fixture = new TemporalScheduleFixture();
      onTestFinished(() => fixture.close());
      const address = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;
      assert(address);
      await fixture.open(address);
      await fixture.schedule.start(crypto.randomUUID());
      const handle = fixture.client.schedule.getHandle(fixture.scheduleId);
      await handle.pause('Synthetic restore qualification');
      const restoredEpoch = crypto.randomUUID();

      // Act
      await fixture.schedule.start(restoredEpoch);

      // Assert: the one stable schedule targets current authority; restoration does not undo a pause.
      const current = await handle.describe();
      expect(current.action.args).toEqual([restoredEpoch]);
      expect(current.action.taskQueue).toBe(fixture.configuration.taskQueue);
      expect(current.state.paused).toBe(true);
    },
    20000,
  );
});
