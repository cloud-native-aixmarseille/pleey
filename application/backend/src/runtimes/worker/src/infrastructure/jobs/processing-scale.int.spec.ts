import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { expect, it } from 'vitest';
import { ProcessingLoadFixture } from '../../test-utils/processing-load.fixture.js';

const server = process.env.PLEEY_TEST_DATABASE_URL;

it.skipIf(!server)(
  'settles accepted imports and media across repeated active consumer changes',
  async ({ onTestFinished }) => {
    // Arrange
    const native = new NativeDatabaseFixture();
    const database = await native.open(server, 'current', 6);
    onTestFinished(() => native.close());
    const processing = new ProcessingLoadFixture();
    onTestFinished(() => processing.close());
    const submissions = 8;
    // Only shorten the isolated queues' backoff. The consumers still stop and retry natively.
    await processing.prepare(database, { submissions, retryDelaySeconds: 0 });
    await processing.start(150);

    // Act
    for (let cycle = 0; cycle < 2; cycle++) {
      const pressure = await processing.withProcessingPressure(async () => {
        await expect
          .poll(
            async () =>
              (await processing.backlog()).every((queue) => queue.consumers === 2 && queue.active > 0 && queue.queued),
            { timeout: 5000 },
          )
          .toBe(true);
      });
      expect(pressure.delayedReads).toBeGreaterThan(0);
      expect((await processing.backlog()).map((queue) => queue.consumers)).toEqual([1, 1]);
    }

    // Assert
    await expect
      .poll(() => processing.completed(), { timeout: 30000 })
      .toEqual({
        imports: submissions,
        media: submissions,
        failed: 0,
      });
    expect(processing.failures).toEqual([]);
  },
  45000,
);
