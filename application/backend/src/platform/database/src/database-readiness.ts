import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { DatabaseReadinessError } from './database-readiness-error.js';
import { PrismaClient } from './generated/client.js';

interface DatabaseReadinessClient {
  $queryRaw(query: TemplateStringsArray): Promise<unknown>;
  $disconnect(): Promise<void>;
}

interface DatabaseReadinessDependencies {
  readSecret: (file: string) => Promise<string>;
  createClient: (connectionString: string, timeout: number) => DatabaseReadinessClient;
  sleep: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
  now: () => number;
  log: (message: string) => void;
}

interface MigrationRecord {
  migration_name: string;
  checksum: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
}

interface DatabaseReadinessOptions {
  secretFile?: string;
  connectionString?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  expectedMigrations?: readonly { readonly name: string; readonly checksum: string }[];
}

const safeCodes = new Set([
  'ENOENT',
  'EACCES',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'P1000',
  'P1001',
  'P1002',
  'P1011',
  'P2010',
]);

export class DatabaseReadiness {
  private readonly readSecret: DatabaseReadinessDependencies['readSecret'];
  private readonly createClient: DatabaseReadinessDependencies['createClient'];
  private readonly sleep: DatabaseReadinessDependencies['sleep'];
  private readonly now: DatabaseReadinessDependencies['now'];
  private readonly log: DatabaseReadinessDependencies['log'];
  constructor({
    readSecret = (file) => readFile(file, 'utf8'),
    createClient = (connectionString, timeout) =>
      new PrismaClient({
        adapter: new PrismaPg({
          connectionString,
          max: 1,
          connectionTimeoutMillis: timeout,
          query_timeout: timeout,
          statement_timeout: timeout,
        }),
        log: [],
      }),
    sleep = (milliseconds, signal) => delay(milliseconds, undefined, { signal }),
    now = Date.now,
    log = (message) => process.stderr.write(`${message}\n`),
  }: Partial<DatabaseReadinessDependencies> = {}) {
    this.readSecret = readSecret;
    this.createClient = createClient;
    this.sleep = sleep;
    this.now = now;
    this.log = log;
  }

  async wait({
    secretFile,
    connectionString,
    timeoutMs,
    signal: callerSignal,
    expectedMigrations,
  }: DatabaseReadinessOptions): Promise<void> {
    if ((!secretFile && !connectionString) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
      throw new DatabaseReadinessError('DATABASE_READINESS_INVALID_ARGUMENTS');
    }

    const started = this.now();
    const deadline = started + timeoutMs;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), timeoutMs);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout.signal]) : timeout.signal;
    let attempts = 0;

    try {
      while (this.now() < deadline && !signal.aborted) {
        attempts += 1;
        let client: DatabaseReadinessClient | undefined;
        let ready = false;
        try {
          const uri = connectionString ?? (await this.bounded(this.readSecret(secretFile ?? ''), signal)).trim();
          if (uri) {
            const parsed = new URL(uri);
            if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
              throw new DatabaseReadinessError('DATABASE_URI_INVALID');
            }
            const attemptTimeout = Math.max(1, Math.min(5000, deadline - this.now()));
            client = this.createClient(uri, attemptTimeout);
            await this.bounded(client.$queryRaw`SELECT 1`, signal);
            if (expectedMigrations) {
              const records = (await this.bounded(
                client.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM _prisma_migrations`,
                signal,
              )) as readonly MigrationRecord[];
              const active = records.filter((record) => record.rolled_back_at === null);
              ready =
                active.length === expectedMigrations.length &&
                active.every(
                  (record) =>
                    record.finished_at !== null &&
                    expectedMigrations.some(
                      (expected) => expected.name === record.migration_name && expected.checksum === record.checksum,
                    ),
                );
              if (!ready) this.log('database-readiness status=waiting reason=incompatible-or-uncommitted-schema');
            } else {
              ready = true;
            }
          }
        } catch (error) {
          const errorCode = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
          const code = typeof errorCode === 'string' && safeCodes.has(errorCode) ? errorCode : 'UNAVAILABLE';
          this.log(
            `database-readiness attempt=${attempts} status=waiting code=${code} elapsedMs=${this.now() - started}`,
          );
        } finally {
          if (client) {
            // Start cleanup even after cancellation. The overall deadline also bounds cleanup.
            await this.bounded(client.$disconnect(), signal);
          }
        }

        if (ready && !signal.aborted && this.now() < deadline) {
          this.log(`database-readiness status=ready attempts=${attempts} elapsedMs=${this.now() - started}`);
          return;
        }
        await this.sleep(Math.min(2000, Math.max(0, deadline - this.now())), signal);
      }
      throw new DatabaseReadinessError('DATABASE_READINESS_TIMEOUT');
    } catch {
      if (callerSignal?.aborted) throw new DatabaseReadinessError('DATABASE_READINESS_CANCELLED');
      if (timeout.signal.aborted || this.now() >= deadline)
        throw new DatabaseReadinessError('DATABASE_READINESS_TIMEOUT');
      throw new DatabaseReadinessError('DATABASE_READINESS_FAILED');
    } finally {
      clearTimeout(timer);
    }
  }

  private bounded<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const abort = () => {
        signal.removeEventListener('abort', abort);
        reject(new DatabaseReadinessError('DATABASE_READINESS_CANCELLED'));
      };
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
      Promise.resolve(operation).then(
        (value) => {
          signal.removeEventListener('abort', abort);
          resolve(value);
        },
        (error) => {
          signal.removeEventListener('abort', abort);
          reject(error);
        },
      );
    });
  }
}
