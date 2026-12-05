import { MediaStorageMigration } from '../media-storage-migration.js';
import { MigrateStoredMediaUseCase } from './migrate-stored-media-use-case.js';

export class UpgradeStoredMediaUseCase {
  constructor(
    private readonly migrations: MediaStorageMigration,
    private readonly migrate: MigrateStoredMediaUseCase,
  ) {}

  async execute(signal: AbortSignal): Promise<void> {
    await this.migrations.reconcile(signal);
    for (;;) {
      signal.throwIfAborted();
      const pending = await this.migrations.pending();
      if (!pending.length) return;
      for (const id of pending) await this.migrate.execute(id, signal);
    }
  }
}
