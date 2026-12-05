import type { LockAcquireResult, LockStore } from '@nestjs/locks';
import type { Database } from '@pleey/backend-database/runtime';
import { partyOwnership } from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { and, eq, gt, sql } from 'drizzle-orm';
import { validate as validUuid } from 'uuid';

/** The native lock store uses the canonical PartyOwnership row, including its generation. */
export class DrizzlePartyLockStore implements LockStore {
  constructor(
    private readonly database: Database,
    private readonly workerInstanceId: string,
  ) {
    if (!validUuid(workerInstanceId)) throw new OperationalError('INVALID_WORKER_INSTANCE');
  }

  async acquire(partyId: string, owner: string, ttl: number): Promise<LockAcquireResult> {
    this.validate(partyId, ttl);
    const [row] = await this.database
      .insert(partyOwnership)
      .values({
        partyId,
        workerInstanceId: this.workerInstanceId,
        leaseToken: owner,
        generation: 1,
        expiresAt: this.expiresIn(ttl),
      })
      .onConflictDoUpdate({
        target: partyOwnership.partyId,
        set: {
          workerInstanceId: this.workerInstanceId,
          leaseToken: owner,
          generation: sql`${partyOwnership.generation} + 1`,
          expiresAt: this.expiresIn(ttl),
        },
        setWhere: sql`(${partyOwnership.leaseToken} IS NULL OR ${partyOwnership.expiresAt} <= clock_timestamp())
        AND ${partyOwnership.generation} < 9007199254740991`,
      })
      .returning({ generation: partyOwnership.generation });
    return row ? { acquired: true, fencingToken: row.generation } : { acquired: false };
  }

  async renew(partyId: string, owner: string, ttl: number): Promise<boolean> {
    this.validate(partyId, ttl);
    const rows = await this.database
      .update(partyOwnership)
      .set({ expiresAt: this.expiresIn(ttl) })
      .where(this.heldBy(partyId, owner))
      .returning({ partyId: partyOwnership.partyId });
    return rows.length === 1;
  }

  async release(partyId: string, owner: string): Promise<boolean> {
    this.validate(partyId);
    // Retain the row and its generation permanently; releases never reset authority.
    const rows = await this.database
      .update(partyOwnership)
      .set({ workerInstanceId: null, leaseToken: null })
      .where(this.heldBy(partyId, owner))
      .returning({ partyId: partyOwnership.partyId });
    return rows.length === 1;
  }

  private heldBy(partyId: string, owner: string) {
    return and(
      eq(partyOwnership.partyId, partyId),
      eq(partyOwnership.workerInstanceId, this.workerInstanceId),
      eq(partyOwnership.leaseToken, owner),
      gt(partyOwnership.expiresAt, sql`clock_timestamp()`),
    );
  }
  private expiresIn(ttl: number) {
    return sql`clock_timestamp() + ${ttl} * interval '1 millisecond'`;
  }
  private validate(partyId: string, ttl?: number): void {
    if (!validUuid(partyId) || (ttl !== undefined && (!Number.isSafeInteger(ttl) || ttl < 1))) {
      throw new OperationalError('INVALID_PARTY_OWNERSHIP_REQUEST');
    }
  }
}
