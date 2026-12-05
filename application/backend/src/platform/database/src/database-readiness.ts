import { setTimeout as delay } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import type { Database } from './database.js';
import { DatabaseReadinessError } from './database-readiness-error.js';
import { readNativeMigrationCatalog } from './migration-catalog.js';

interface DatabaseReadinessDependencies {
  sleep(milliseconds: number, signal?: AbortSignal): Promise<void>;
  now(): number;
  log(message: string): void;
}

interface DatabaseReadinessOptions {
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  readonly requireSchema?: boolean;
  readonly expectedMigrations?: ReturnType<typeof readNativeMigrationCatalog>;
}

interface SchemaReadinessRow extends Record<string, unknown> {
  ready: boolean;
  migrations: { checksum: string; createdAt: number }[];
}

const safeCodes = new Set(['ECONNREFUSED', 'ETIMEDOUT', '28P01', '28000', '42P01', '57014', '57P03']);

/** Borrows the root pool. Cancellation never releases a connection with an unsettled query. */
export class DatabaseReadiness {
  private readonly dependencies: DatabaseReadinessDependencies;

  constructor(
    private readonly database: Pick<Database, 'execute'>,
    dependencies: Partial<DatabaseReadinessDependencies> = {},
  ) {
    this.dependencies = {
      sleep: (milliseconds, signal) => delay(milliseconds, undefined, { signal }),
      now: Date.now,
      log: (message) => process.stderr.write(`${message}\n`),
      ...dependencies,
    };
  }

  async wait({
    timeoutMs,
    signal: callerSignal,
    requireSchema = true,
    expectedMigrations = readNativeMigrationCatalog(),
  }: DatabaseReadinessOptions): Promise<void> {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1)
      throw new DatabaseReadinessError('DATABASE_READINESS_INVALID_ARGUMENTS');
    const { now, sleep, log } = this.dependencies;
    const started = now();
    const deadline = started + timeoutMs;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), timeoutMs);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout.signal]) : timeout.signal;
    let attempts = 0;
    try {
      while (now() < deadline && !signal.aborted) {
        attempts += 1;
        let ready = false;
        try {
          if (requireSchema) {
            // One statement observes the exact committed migration set and data finalization together.
            const result = await this.bounded(
              this.database.execute<SchemaReadinessRow>(sql`
              SELECT COALESCE((SELECT data_ready FROM installation_state WHERE id = 1), false) AS ready,
                COALESCE(jsonb_agg(jsonb_build_object('checksum', hash, 'createdAt', created_at)
                  ORDER BY created_at), '[]'::jsonb) AS migrations
              FROM drizzle.__drizzle_migrations
            `),
              signal,
            );
            const state = result.rows[0];
            ready =
              state?.ready === true &&
              state.migrations.length === expectedMigrations.length &&
              state.migrations.every(
                (record, index) =>
                  record.checksum === expectedMigrations[index].checksum &&
                  record.createdAt === expectedMigrations[index].createdAt,
              );
            if (!ready) log('database-readiness status=waiting reason=incompatible-or-uncommitted-schema');
          } else {
            await this.bounded(this.database.execute(sql`SELECT 1`), signal);
            ready = true;
          }
        } catch (error) {
          const errorCode = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
          const code = typeof errorCode === 'string' && safeCodes.has(errorCode) ? errorCode : 'UNAVAILABLE';
          log(`database-readiness attempt=${attempts} status=waiting code=${code} elapsedMs=${now() - started}`);
        }
        if (ready && !signal.aborted && now() < deadline) {
          log(`database-readiness status=ready attempts=${attempts} elapsedMs=${now() - started}`);
          return;
        }
        await sleep(Math.min(2000, Math.max(0, deadline - now())), signal);
      }
      throw new DatabaseReadinessError('DATABASE_READINESS_TIMEOUT');
    } catch {
      if (callerSignal?.aborted) throw new DatabaseReadinessError('DATABASE_READINESS_CANCELLED');
      if (timeout.signal.aborted || now() >= deadline) throw new DatabaseReadinessError('DATABASE_READINESS_TIMEOUT');
      throw new DatabaseReadinessError('DATABASE_READINESS_FAILED');
    } finally {
      clearTimeout(timer);
    }
  }

  private bounded<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const abort = () => reject(new DatabaseReadinessError('DATABASE_READINESS_CANCELLED'));
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
      // Both outcomes remain observed after cancellation; the pool retains its native query lifecycle.
      operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }
}
