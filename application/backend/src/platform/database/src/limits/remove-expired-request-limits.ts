import { sql } from 'drizzle-orm';
import type { Database } from '../database.js';

/** Bounded ordinary-worker maintenance, separate from native atomic counter operations. */
export async function removeExpiredRequestLimits(database: Database): Promise<number> {
  const removed = await database.execute(sql`
    DELETE FROM request_limits WHERE key IN (
      SELECT key FROM request_limits WHERE expire < clock_timestamp() - interval '1 hour'
      ORDER BY expire, key LIMIT 1000 FOR UPDATE SKIP LOCKED
    ) RETURNING key
  `);
  return removed.rows.length;
}
