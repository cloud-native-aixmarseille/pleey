import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { borrowDatabase, type Database, type PostgresDatabase } from '@pleey/backend-database/runtime';
import * as tables from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { sql } from 'drizzle-orm';
import { migrate as migratePostgres } from 'drizzle-orm/node-postgres/migrator';
import { ReleaseUpgrade, type ReleaseUpgradeSession } from '../../application/release-upgrade.js';
import { ReleaseUpgradeErrorCode } from '../../domain/release-upgrade-error-code.js';
import { migrationDirectory, readNativeMigrationCatalog, readPreviousMigrationCatalog } from './migration-catalog.js';
import { withNativeMigrationView } from './native-migration-view.js';

interface PreviousMigrationRecord {
  name: string;
  checksum: string;
  finished: boolean;
}

interface BaselineSnapshot {
  tables: Record<string, { name: string; columns: Record<string, { name: string; type: string; notNull: boolean }> }>;
}

async function checkPreviousSchema(database: Database): Promise<void> {
  const snapshot = JSON.parse(
    readFileSync(join(migrationDirectory, 'meta/0000_snapshot.json'), 'utf8'),
  ) as BaselineSnapshot;
  const expected = Object.values(snapshot.tables)
    .flatMap((table) =>
      Object.values(table.columns).map(
        (column) =>
          `${table.name}.${column.name}:${column.notNull}:${column.type
            .replace('varchar', 'character varying')
            .replace('timestamp (', 'timestamp(')
            .replace(/^(timestamp\(\d+\))$/, '$1 without time zone')}`,
      ),
    )
    .sort();
  const observed = await database
    .select({
      table: sql<string>`c.relname`,
      column: sql<string>`a.attname`,
      notNull: sql<boolean>`a.attnotnull`,
      type: sql<string>`format_type(a.atttypid, a.atttypmod)`,
    })
    .from(sql`pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid`)
    .where(
      sql`n.nspname = 'public' AND a.attnum > 0 AND NOT a.attisdropped AND c.relname IN (${sql.join(
        Object.values(snapshot.tables).map((table) => sql`${table.name}`),
        sql`, `,
      )})`,
    );
  const actual = observed.map((column) => `${column.table}.${column.column}:${column.notNull}:${column.type}`).sort();
  if (expected.length !== actual.length || expected.some((column, index) => column !== actual[index])) {
    throw new OperationalError(ReleaseUpgradeErrorCode.DATABASE_PREVIOUS_SCHEMA_MISMATCH);
  }
}

async function adoptPreviousHistory(database: Database): Promise<void> {
  const [present] = await database
    .select({
      previous: sql<string | null>`to_regclass('public._prisma_migrations')`,
      native: sql<string | null>`to_regclass('drizzle.__drizzle_migrations')`,
      users: sql<string | null>`to_regclass('public.users')`,
    })
    .from(sql`(SELECT 1) AS installation`);
  if (present.native) {
    const records = await database.select({ hash: sql<string>`hash` }).from(sql`drizzle.__drizzle_migrations`);
    if (records.length > 0) return;
  }
  if (!present.previous) {
    if (present.users) throw new OperationalError(ReleaseUpgradeErrorCode.DATABASE_MIGRATION_PROVENANCE_MISSING);
    return;
  }

  const expected = readPreviousMigrationCatalog();
  const actual = (await database
    .select({
      name: sql<string>`migration_name`,
      checksum: sql<string>`checksum`,
      finished: sql<boolean>`finished_at IS NOT NULL`,
    })
    .from(sql`public._prisma_migrations`)
    .where(sql`rolled_back_at IS NULL`)) satisfies PreviousMigrationRecord[];
  actual.sort((left, right) => left.name.localeCompare(right.name));
  if (
    actual.length !== expected.length ||
    actual.some(
      (record, index) =>
        !record.finished || expected[index].name !== record.name || expected[index].checksum !== record.checksum,
    )
  )
    throw new OperationalError(ReleaseUpgradeErrorCode.DATABASE_PREVIOUS_MIGRATION_MISMATCH);
  await checkPreviousSchema(database);

  // This is the one-time checked baseline. All subsequent execution/history belongs to Drizzle.
  const [baseline] = readNativeMigrationCatalog();
  await database.transaction(async (transaction) => {
    await transaction.execute(sql`CREATE SCHEMA IF NOT EXISTS drizzle`);
    await transaction.execute(
      sql`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at BIGINT)`,
    );
    await transaction.execute(
      sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${baseline.checksum}, ${baseline.createdAt})`,
    );
  });
}

async function assertMigrationHistory(database: Database): Promise<void> {
  const [present] = await database
    .select({ history: sql<string | null>`to_regclass('drizzle.__drizzle_migrations')` })
    .from(sql`(SELECT 1) AS installation`);
  if (!present.history) return;
  const actual = await database
    .select({ hash: sql<string>`hash`, createdAt: sql<string>`created_at::text` })
    .from(sql`drizzle.__drizzle_migrations`)
    .orderBy(sql`created_at`);
  const expected = readNativeMigrationCatalog();
  if (
    actual.length > expected.length ||
    actual.some(
      (record, index) =>
        record.hash !== expected[index].checksum || Number(record.createdAt) !== expected[index].createdAt,
    )
  )
    throw new OperationalError(ReleaseUpgradeErrorCode.DATABASE_MIGRATION_HISTORY_MISMATCH);
}

export class PostgresReleaseUpgrade extends ReleaseUpgrade {
  constructor(
    private readonly database: PostgresDatabase,
    private readonly convertData: (database: Database) => Promise<void>,
    private readonly checkPrerequisites: (database: Database) => Promise<void>,
    private readonly initializeRuntime: (database: Database) => Promise<void>,
    private readonly signal: AbortSignal,
  ) {
    super();
  }

  async exclusively(work: (session: ReleaseUpgradeSession) => Promise<void>): Promise<void> {
    const connection = await this.database.$client.connect();
    try {
      await connection.query('SELECT pg_advisory_lock(1869898093, 2)');
      const target = borrowDatabase(connection);
      await work({
        preflight: async () => {
          await assertMigrationHistory(target);
          await this.checkPrerequisites(target);
        },
        prepareSchema: async () => {
          await adoptPreviousHistory(target);
          const [existing] = await target
            .select({ installation: sql<string | null>`to_regclass('public.installation_state')` })
            .from(sql`(SELECT 1) AS installation`);
          if (existing.installation) await target.update(tables.installationState).set({ dataReady: false });
          // Old references must remain available until external-file conversion has been verified.
          await withNativeMigrationView('0013_media_storage_migration', (directory) =>
            migratePostgres(target, { migrationsFolder: directory }),
          );
        },
        convertData: async () => {
          await this.convertData(target);
        },
        completeSchema: async () => {
          // Native SQL asserts conversion completeness, archives old context and retires old columns atomically.
          await migratePostgres(target, { migrationsFolder: migrationDirectory });
        },
        initializeRuntime: async () => {
          await this.initializeRuntime(target);
        },
        verifyAndActivate: async () => {
          this.signal.throwIfAborted();
          await target
            .insert(tables.installationState)
            .values({ id: 1, dataReady: true })
            .onConflictDoUpdate({ target: tables.installationState.id, set: { dataReady: true } });
        },
      });
    } finally {
      try {
        await connection.query('SELECT pg_advisory_unlock(1869898093, 2)');
      } finally {
        connection.release();
      }
    }
  }
}
