import { users } from '@pleey/backend-database/schema';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { count, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { JobClientMode } from './create-job-client.js';
import { jobTransaction } from './job-transaction.js';
import { startJobClient } from './start-job-client.js';
import { createTestJobClient } from './test-utils/create-test-job-client.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider native job enlistment', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'commits and rolls back business state with job acceptance, then consumes after restart',
    async () => {
      // This boundary needs real drivers: a queue mock cannot detect a transaction escaping its connection.
      const fixture = new NativeDatabaseFixture();
      const database = await fixture.open(url);
      const migrator = createTestJobClient(database, {
        mode: JobClientMode.MIGRATION,
        instanceName: 'qualification-migration',
      });
      const producer = createTestJobClient(database, {
        mode: JobClientMode.PRODUCER,
        instanceName: 'qualification-producer',
      });
      const resumed = createTestJobClient(database, {
        mode: JobClientMode.PRODUCER,
        instanceName: 'qualification-resumed',
      });
      const failures: Error[] = [];
      for (const client of [migrator, producer, resumed])
        client.on('error', (error) => {
          failures.push(error);
        });
      const queue = 'identity-qualification-v1';
      const id = uuidv7();
      try {
        await migrator.start();
        await migrator.createQueue(queue, { retryLimit: 2, retryDelay: 0 });
        await migrator.stop();
        await expect(startJobClient(producer, ['absent-queue'])).rejects.toThrow('does not exist');
        await startJobClient(producer, [queue]);

        await expect(
          database.transaction(async (transaction) => {
            await transaction.insert(users).values({ id, username: 'rolled-back', email: 'rollback@example.test' });
            await producer.send(queue, { userId: id }, { db: jobTransaction(transaction) });
            throw new Error('REJECT_ACCEPTANCE');
          }),
        ).rejects.toThrow('REJECT_ACCEPTANCE');
        expect(await database.select({ total: count() }).from(users)).toEqual([{ total: 0 }]);
        expect(await producer.fetch(queue)).toEqual([]);

        await expect(
          database.transaction(async (transaction) => {
            await transaction.insert(users).values({ id, username: 'queue-failure', email: 'queue@example.test' });
            await producer.send(queue, { userId: id }, { id: 'invalid-job-id', db: jobTransaction(transaction) });
          }),
        ).rejects.toThrow();
        expect(await database.select({ total: count() }).from(users)).toEqual([{ total: 0 }]);

        const jobId = await database.transaction(async (transaction) => {
          await transaction.insert(users).values({ id, username: 'committed', email: 'committed@example.test' });
          return producer.send(queue, { userId: id }, { db: jobTransaction(transaction) });
        });
        await producer.stop();
        await startJobClient(resumed, [queue]);
        const [job] = await resumed.fetch<{ userId: string }>(queue);
        expect(job).toMatchObject({ id: jobId, data: { userId: id } });

        // Completion must also roll back with its business effect, leaving the native attempt recoverable.
        await expect(
          database.transaction(async (transaction) => {
            await transaction.update(users).set({ username: 'uncommitted-handler' }).where(eq(users.id, id));
            await resumed.complete(queue, job, null, { db: jobTransaction(transaction) });
            throw new Error('REJECT_COMPLETION');
          }),
        ).rejects.toThrow('REJECT_COMPLETION');
        expect((await resumed.findJobs(queue, { id: job.id }))[0]?.state).toBe('active');
        expect(await database.select({ name: users.username }).from(users)).toEqual([{ name: 'committed' }]);
        await database.transaction(async (transaction) => {
          await transaction.update(users).set({ username: 'delivered' }).where(eq(users.id, id));
          await resumed.complete(queue, job, null, { db: jobTransaction(transaction) });
        });
        expect((await resumed.findJobs(queue, { id: job.id }))[0]?.state).toBe('completed');
        await resumed.stop();
        expect(await database.select({ name: users.username }).from(users)).toEqual([{ name: 'delivered' }]);
        expect(failures).toEqual([]);
      } finally {
        for (const client of [resumed, producer, migrator]) await client.stop();
        await fixture.close();
      }
    },
    30_000,
  );
});
