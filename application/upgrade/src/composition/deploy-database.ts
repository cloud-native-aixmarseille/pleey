import { randomUUID } from 'node:crypto';
import { DatabaseReadiness } from '@pleey/backend-database/readiness';
import { createDatabase, type DatabaseConfiguration } from '@pleey/backend-database/runtime';
import { installationState } from '@pleey/backend-database/schema';
import { fileStagingCleanupQueue } from '@pleey/backend-file-storage/infrastructure';
import { importFailureQueue, importMaintenanceQueue, importQueue } from '@pleey/backend-games/deployment';
import {
  IDENTITY_MAINTENANCE_QUEUE,
  identityJobQueues,
  invalidateRestoredIdentities,
} from '@pleey/backend-identity/deployment';
import { createJobClient, databaseMaintenanceQueue, JobClientMode, jobTransaction } from '@pleey/backend-jobs/runtime';
import { mediaJobQueues } from '@pleey/backend-media/deployment';
import {
  coordinationStartQueue,
  invalidateRestoredPartyAuthority,
  partyRuntimeQueue,
} from '@pleey/backend-parties/deployment';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { ReleaseUpgradeErrorCode } from '../domain/release-upgrade-error-code.js';
import { waitForQueueMigrations } from '../infrastructure/database/wait-for-queue-migrations.js';
import { finalizeImportedAccounts } from '../infrastructure/identity/finalize-imported-accounts.js';
import { requiresMediaUpgrade } from '../infrastructure/media/inspect-legacy-media.js';
import { verifyUpgradeStorage } from '../infrastructure/media/verify-upgrade-storage.js';
import { createMediaUpgrade, type MediaUpgradeResources } from './create-media-upgrade.js';
import { migrateDatabase } from './migrate-database.js';

export async function deployDatabase(
  configuration: DatabaseConfiguration,
  signal: AbortSignal,
  {
    restore = false,
    media,
  }: { readonly restore?: boolean; readonly media?: () => Promise<MediaUpgradeResources> } = {},
): Promise<void> {
  const database = createDatabase(configuration);
  try {
    await new DatabaseReadiness(database).wait({ timeoutMs: 120_000, signal, requireSchema: false });
    signal.throwIfAborted();
    let mediaResources: MediaUpgradeResources | undefined;
    await migrateDatabase(
      database,
      async (target) => {
        if (mediaResources) await createMediaUpgrade(target, mediaResources).execute(signal);
        signal.throwIfAborted();
        await finalizeImportedAccounts(target);
        signal.throwIfAborted();
      },
      {
        signal,
        initializeRuntime: async (target) => {
          // Borrow the locked migration connection, including when the configured pool has only one slot.
          const jobs = createJobClient(target, { mode: JobClientMode.MIGRATION, instanceName: 'migration' });
          jobs.on('error', () => process.stderr.write('Durable queue migration failed.\n'));
          try {
            await jobs.start();
            await waitForQueueMigrations(jobs, signal);
            for (const queue of [
              ...identityJobQueues,
              ...mediaJobQueues,
              importFailureQueue,
              importQueue,
              importMaintenanceQueue,
              partyRuntimeQueue,
              coordinationStartQueue,
              databaseMaintenanceQueue,
              fileStagingCleanupQueue,
            ]) {
              signal.throwIfAborted();
              await jobs.createQueue(queue.name, queue.options);
            }
            // Only retired release-conversion queues are removed; accepted business work remains intact.
            for (const queue of [
              'media-storage-migration-maintenance-v1',
              'media-storage-migration-v1',
              'media-storage-migration-failure-v1',
            ]) {
              await jobs.unschedule(queue);
              await jobs.deleteQueue(queue);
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
        },
        preflight: async (target) => {
          if (!(await requiresMediaUpgrade(target))) return;
          if (!media) throw new OperationalError(ReleaseUpgradeErrorCode.UPGRADE_MEDIA_STORAGE_REQUIRED);
          mediaResources = await media();
          await verifyUpgradeStorage(mediaResources.storage, signal);
        },
      },
    );
  } finally {
    await database.$client.end();
  }
}
