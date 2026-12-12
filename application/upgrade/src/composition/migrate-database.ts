import type { Database, PostgresDatabase } from '@pleey/backend-database/runtime';
import { UpgradeInstallationUseCase } from '../application/use-cases/upgrade-installation-use-case.js';
import { PostgresReleaseUpgrade } from '../infrastructure/database/postgres-release-upgrade.js';

export async function migrateDatabase(
  database: PostgresDatabase,
  finalize: (database: Database) => Promise<void>,
  {
    preflight = async () => {},
    initializeRuntime = async () => {},
    signal = new AbortController().signal,
  }: {
    readonly preflight?: (database: Database) => Promise<void>;
    readonly initializeRuntime?: (database: Database) => Promise<void>;
    readonly signal?: AbortSignal;
  } = {},
): Promise<void> {
  const upgrade = new PostgresReleaseUpgrade(database, finalize, preflight, initializeRuntime, signal);
  await new UpgradeInstallationUseCase(upgrade).execute(signal);
}
