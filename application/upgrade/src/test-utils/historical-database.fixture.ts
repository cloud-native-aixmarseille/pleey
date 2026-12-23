import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PostgresDatabase } from '@pleey/backend-database/runtime';
import { type EmbeddedDatabase, NativeDatabaseFixture, type TestDatabase } from '@pleey/backend-database/testing';
import { sql } from 'drizzle-orm';
import { migrate as migratePostgres } from 'drizzle-orm/node-postgres/migrator';
import { migrate as migrateEmbedded } from 'drizzle-orm/pglite/migrator';
import {
  previousMigrationDirectory,
  readPreviousMigrationCatalog,
} from '../infrastructure/database/migration-catalog.js';
import { withNativeMigrationView } from '../infrastructure/database/native-migration-view.js';

export enum HistoricalSchema {
  PREVIOUS_RELEASE = 'previous-release',
  PHASE_02 = '0008_import-historical-score-facts',
  BEFORE_MEDIA_CUTOVER = '0013_media_storage_migration',
}

/** Historical source data belongs exclusively to release-upgrade tests. */
export class HistoricalDatabaseFixture extends NativeDatabaseFixture {
  constructor(private readonly historical: HistoricalSchema) {
    super();
  }

  protected override async initializeSchema(database: TestDatabase): Promise<void> {
    if (this.historical === HistoricalSchema.PREVIOUS_RELEASE) {
      for (const migration of readPreviousMigrationCatalog()) {
        const statements = await readFile(join(previousMigrationDirectory, migration.name, 'migration.sql'), 'utf8');
        if ('exec' in database.$client) await database.$client.exec(statements);
        else await database.$client.query(statements);
      }
      await database.execute(
        sql`CREATE TABLE _prisma_migrations (migration_name TEXT, checksum TEXT, finished_at TIMESTAMPTZ, rolled_back_at TIMESTAMPTZ)`,
      );
      for (const migration of readPreviousMigrationCatalog())
        await database.execute(
          sql`INSERT INTO _prisma_migrations VALUES (${migration.name}, ${migration.checksum}, now(), NULL)`,
        );
      return;
    }
    await withNativeMigrationView(this.historical, async (directory) => {
      const options = { migrationsFolder: directory };
      if ('exec' in database.$client) await migrateEmbedded(database as EmbeddedDatabase, options);
      else await migratePostgres(database as PostgresDatabase, options);
    });
  }
}
