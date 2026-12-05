import assert from 'node:assert/strict';
import { AppEnvironment } from '@pleey/backend-configuration';
import { createAppEnvironmentFixture } from '@pleey/backend-configuration/testing';
import { installationState } from '@pleey/backend-database/schema';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { startServingProcess } from './start-serving-process.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('native serving-process lifecycle', () => {
  it.skipIf(!serverUrl)(
    'runs shutdown hooks and closes the pool after a standalone role fails during initialization',
    async () => {
      // Arrange: only a real Nest context can prove cleanup after a native lifecycle hook rejects.
      assert(serverUrl);
      const fixture = new NativeDatabaseFixture();
      const database = await fixture.open(serverUrl);
      try {
        await database.insert(installationState).values({ id: 1, dataReady: true });
        assert(database.$client.options.connectionString);
        const uri = new URL(database.$client.options.connectionString);
        uri.searchParams.set('application_name', 'pleey-phase02-failed-start');
        const events: string[] = [];
        const consumer = {
          onModuleInit() {
            events.push('opening');
            throw new Error('ISOLATED_STARTUP_FAILURE');
          },
          onModuleDestroy() {
            events.push('closed');
          },
        };
        const environment = new AppEnvironment(createAppEnvironmentFixture({ DATABASE_URL: uri.toString() }));
        // Act
        await expect(
          startServingProcess(
            {
              worker: () => async () => ({
                module: { module: class Worker {}, providers: [{ provide: 'isolated-consumer', useValue: consumer }] },
              }),
            },
            environment,
          ),
        ).rejects.toThrow('ISOLATED_STARTUP_FAILURE');
        // Assert
        expect(events).toEqual(['opening', 'closed']);
        const connections = await database.execute(
          sql`SELECT count(*)::int AS count FROM pg_stat_activity WHERE application_name = 'pleey-phase02-failed-start'`,
        );
        expect(connections.rows).toEqual([{ count: 0 }]);
      } finally {
        await fixture.close();
      }
    },
    20_000,
  );
});
