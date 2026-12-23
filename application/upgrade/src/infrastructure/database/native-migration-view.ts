import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { ReleaseUpgradeErrorCode } from '../../domain/release-upgrade-error-code.js';
import { migrationDirectory } from './migration-catalog.js';

/** Give the native migrator a checked prefix of the same journal, preserving every SQL byte and checksum. */
export async function withNativeMigrationView(
  lastTag: string,
  operation: (directory: string) => Promise<void>,
): Promise<void> {
  const journal = JSON.parse(await readFile(join(migrationDirectory, 'meta/_journal.json'), 'utf8')) as {
    entries: { tag: string; idx: number }[];
  };
  const boundary = journal.entries.findIndex((entry) => entry.tag === lastTag);
  if (boundary < 0) throw new OperationalError(ReleaseUpgradeErrorCode.UPGRADE_SCHEMA_BOUNDARY_MISSING);
  journal.entries = journal.entries.slice(0, boundary + 1);
  const directory = await mkdtemp(join(tmpdir(), 'pleey-upgrade-schema-'));
  try {
    await mkdir(join(directory, 'meta'));
    await writeFile(join(directory, 'meta/_journal.json'), JSON.stringify(journal));
    for (const entry of journal.entries) {
      await copyFile(join(migrationDirectory, `${entry.tag}.sql`), join(directory, `${entry.tag}.sql`));
    }
    await operation(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
