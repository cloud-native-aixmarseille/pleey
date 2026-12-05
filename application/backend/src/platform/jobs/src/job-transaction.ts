import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { sql } from 'drizzle-orm';
import { type Db, fromDrizzle } from 'pg-boss';

/** Enlist native job operations in the business adapter's existing transaction. */
export function jobTransaction(transaction: DatabaseTransaction): Db {
  return fromDrizzle(transaction, sql);
}
