import { vi } from 'vitest';
import type { Database } from '../../../database.js';

export class DatabaseReadinessFixture {
  elapsed = 0;
  readonly query = vi
    .fn<(query: unknown) => Promise<{ rows: Record<string, unknown>[]; fields: never[] }>>()
    .mockResolvedValue({ rows: [], fields: [] });
  readonly database = { execute: this.query as unknown as Database['execute'] };
  readonly sleep = vi.fn(async (milliseconds: number) => {
    this.elapsed += milliseconds;
  });
  readonly log = vi.fn();
  readonly migrations = [{ checksum: 'expected-migration', createdAt: 1234 }];

  dependencies() {
    return { sleep: this.sleep, now: () => this.elapsed, log: this.log };
  }
}
