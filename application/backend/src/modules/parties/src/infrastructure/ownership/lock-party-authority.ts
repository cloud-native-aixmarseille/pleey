import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { partyOwnership } from '@pleey/backend-database/schema';
import { sql } from 'drizzle-orm';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';

/** Call inside the transaction that mutates protected data, after sorted identity locks. */
export async function lockPartyAuthority(
  transaction: DatabaseTransaction,
  authority: PartyAuthority,
  mode: 'share' | 'update' = 'share',
): Promise<number> {
  // The materialized row-locking CTE finishes before the outer clock expression is evaluated.
  // A clock in the locked SELECT itself could be captured before a lock wait.
  const {
    rows: [current],
  } = await transaction.execute<{
    workerInstanceId: string | null;
    leaseToken: string | null;
    generation: string | number;
    expiresAtMs: string | number;
    now: string | number;
  }>(sql`WITH locked_authority AS MATERIALIZED (
      SELECT worker_instance_id, lease_token, generation, expires_at FROM ${partyOwnership}
      WHERE party_id = ${authority.partyId} FOR ${mode === 'share' ? sql`SHARE` : sql`UPDATE`}
    )
    SELECT worker_instance_id AS "workerInstanceId", lease_token AS "leaseToken", generation,
      floor(extract(epoch from expires_at) * 1000)::bigint AS "expiresAtMs",
      floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now
    FROM locked_authority`);
  if (
    !current ||
    current.workerInstanceId !== authority.workerInstanceId ||
    current.leaseToken !== authority.leaseToken ||
    Number(current.generation) !== authority.generation ||
    Number(current.expiresAtMs) <= Number(current.now)
  ) {
    throw new PartyCommandNotAvailableError({ reason: 'authorityLost' });
  }
  return Number(current.now);
}
