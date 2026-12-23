import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';

export const migrationDirectory = join(__dirname, '../../../drizzle');
export const previousMigrationDirectory = join(__dirname, '../../../previous-migrations');

export function readNativeMigrationCatalog(): readonly { checksum: string; createdAt: number }[] {
  return readMigrationFiles({ migrationsFolder: migrationDirectory }).map((migration) => ({
    checksum: migration.hash,
    createdAt: migration.folderMillis,
  }));
}

export function readPreviousMigrationCatalog(): readonly { name: string; checksum: string }[] {
  const directory = previousMigrationDirectory;
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((entry) => ({
      name: entry.name,
      checksum: createHash('sha256')
        .update(readFileSync(join(directory, entry.name, 'migration.sql')))
        .digest('hex'),
    }));
}
