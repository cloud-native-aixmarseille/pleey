import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readBundledMigrations(): readonly { readonly name: string; readonly checksum: string }[] {
  const directory = join(__dirname, '../prisma/migrations');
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
