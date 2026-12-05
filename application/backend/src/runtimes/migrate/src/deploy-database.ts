import { randomUUID } from 'node:crypto';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';
import { createDatabase, type DatabaseConfiguration, migrateDatabase } from '@pleey/backend-database/runtime';
import { installationState } from '@pleey/backend-database/schema';
import {
  finalizeImportedAccounts,
  IDENTITY_MAINTENANCE_QUEUE,
  identityJobQueues,
  invalidateRestoredIdentities,
} from '@pleey/backend-identity/migration';
import { createJobClient, databaseMaintenanceQueue, JobClientMode, jobTransaction } from '@pleey/backend-jobs/runtime';
import { mediaJobQueues } from '@pleey/backend-media/migration';
import { invalidateRestoredPartyAuthority, partyRuntimeQueue } from '@pleey/backend-parties/migration';

export async function deployDatabase(
  configuration: DatabaseConfiguration,
  signal: AbortSignal,
  { restore = false }: { readonly restore?: boolean } = {},
): Promise<void> {
  const database = createDatabase(configuration);
  try {
    await new DatabaseReadiness(database).wait({ timeoutMs: 120_000, signal, requireSchema: false });
    signal.throwIfAborted();
    await migrateDatabase(database, async (target) => {
      signal.throwIfAborted();
      await finalizeImportedAccounts(target);
      signal.throwIfAborted();
      // Borrow the locked migration connection, including when the configured pool has only one slot.
      const jobs = createJobClient(target, { mode: JobClientMode.MIGRATION, instanceName: 'migration' });
      jobs.on('error', () => process.stderr.write('Durable queue migration failed.\n'));
      try {
        await jobs.start();
        for (const queue of [...identityJobQueues, ...mediaJobQueues, partyRuntimeQueue, databaseMaintenanceQueue]) {
          signal.throwIfAborted();
          await jobs.createQueue(queue.name, queue.options);
        }
        if (restore) {
          await target.transaction(async (transaction) => {
            signal.throwIfAborted();
            await invalidateRestoredIdentities(transaction);
            await invalidateRestoredPartyAuthority(transaction);
            await transaction.update(installationState).set({ authorityEpoch: randomUUID() });
            await jobs.send(
              IDENTITY_MAINTENANCE_QUEUE,
              { version: 1 },
              {
                singletonKey: 'sweep',
                db: jobTransaction(transaction),
              },
            );
            signal.throwIfAborted();
          });
        }
      } finally {
        await jobs.stop({ close: false });
      }
      signal.throwIfAborted();
    });
  } finally {
    await database.$client.end();
  }
}
