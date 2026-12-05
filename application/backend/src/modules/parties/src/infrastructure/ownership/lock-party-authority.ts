import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { partyOwnership } from '@pleey/backend-database/schema';
import { eq, sql } from 'drizzle-orm';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';

/** Call inside the transaction that mutates protected data, after sorted identity locks. */
export async function lockPartyAuthority(
  transaction: DatabaseTransaction,
  authority: PartyAuthority,
  mode: 'share' | 'update' = 'share',
): Promise<number> {
  const [current] = await transaction
    .select()
    .from(partyOwnership)
    .where(eq(partyOwnership.partyId, authority.partyId))
    .for(mode);
  // Evaluate database time AFTER waiting for the row, not in the SELECT's pre-lock snapshot.
  const {
    rows: [time],
  } = await transaction.execute<{ now: number }>(
    sql`SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now`,
  );
  if (
    !current ||
    current.workerInstanceId !== authority.workerInstanceId ||
    current.leaseToken !== authority.leaseToken ||
    current.generation !== authority.generation ||
    current.expiresAt.getTime() <= Number(time.now)
  ) {
    throw new PartyCommandNotAvailableError({ reason: 'authorityLost' });
  }
  return Number(time.now);
}
