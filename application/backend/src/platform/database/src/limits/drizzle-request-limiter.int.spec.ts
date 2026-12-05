import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { requestLimits } from '../schema.js';
import { NativeDatabaseFixture } from '../test-utils/native-database.fixture.js';
import { DrizzleRequestLimiter } from './drizzle-request-limiter.js';
import { removeExpiredRequestLimits } from './remove-expired-request-limits.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzleRequestLimiter', () => {
  describe.each([
    { provider: 'PGlite fixture', url: undefined, enabled: true },
    { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
  ])('$provider request limits', ({ url, enabled }) => {
    it.skipIf(!enabled)(
      'shares atomic budgets across instances, expires counters and fails closed on store errors',
      async () => {
        // Arrange: real concurrent upserts cannot be validated by mocking the counter library.
        const fixture = new NativeDatabaseFixture();
        const database = await fixture.open(url, 'current', 4);
        const first = new DrizzleRequestLimiter(database, 'qualification-secret-at-least-32-bytes', {
          namespace: 'qualification',
          points: 3,
          durationSeconds: 60,
        });
        const second = new DrizzleRequestLimiter(database, 'qualification-secret-at-least-32-bytes', {
          namespace: 'qualification',
          points: 3,
          durationSeconds: 60,
        });
        try {
          // Act
          const results = await Promise.all(
            Array.from({ length: 20 }, (_, index) => (index % 2 ? first : second).consume('player@example.test')),
          );
          // Assert
          expect(results.filter((result) => result.allowed)).toHaveLength(3);
          expect(results.filter((result) => !result.allowed).every((result) => result.retryAfterSeconds > 0)).toBe(
            true,
          );
          expect((await first.consume('another@example.test')).allowed).toBe(true);
          const records = await database.select().from(requestLimits);
          expect(records).toHaveLength(2);
          expect(JSON.stringify(records)).not.toContain('example.test');
          const exhausted = records.find((record) => record.points === 20);
          assert(exhausted);
          const exhaustedKey = exhausted.key;
          await database
            .update(requestLimits)
            .set({ expire: new Date(Date.now() - 1) })
            .where(eq(requestLimits.key, exhaustedKey));
          expect((await first.consume('player@example.test')).allowed).toBe(true);
          await database
            .update(requestLimits)
            .set({ expire: new Date(Date.now() - 3_600_001) })
            .where(eq(requestLimits.key, exhaustedKey));
          await removeExpiredRequestLimits(database);
          expect(await database.select().from(requestLimits)).toHaveLength(1);
          expect((await first.consume('player@example.test')).allowed).toBe(true);
        } finally {
          await fixture.close();
        }
        await expect(first.consume('player@example.test')).rejects.toThrow('REQUEST_LIMIT_UNAVAILABLE');
      },
      15_000,
    );
  });
});
