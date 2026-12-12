import type { LockAcquireResult, LockStore } from '@nestjs/locks';
import type { Database } from '@pleey/backend-database/runtime';
import { partyOwnership } from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { and, eq, gt, sql } from 'drizzle-orm';
import { validate as validUuid } from 'uuid';
import type { DrizzleWorkerInstancePersistence } from '../lifecycle/drizzle-worker-instance-persistence.js';
import { decodePartyLeaseKey } from './party-lease-key.js';

/** The native lock store uses the canonical PartyOwnership row, including its generation. */
export class DrizzlePartyLockStore implements LockStore {
  constructor(
    private readonly database: Database,
    private readonly workerInstanceId: string,
    private readonly workers?: DrizzleWorkerInstancePersistence,
  ) {
    if (!validUuid(workerInstanceId)) throw new OperationalError('INVALID_WORKER_INSTANCE');
  }

  async acquire(key: string, owner: string, ttl: number): Promise<LockAcquireResult> {
    const { partyId, preparation } = decodePartyLeaseKey(key);
    this.validate(partyId, ttl);
    return this.database.transaction(async (transaction) => {
      if (
        this.workers &&
        !(await this.workers.lockForPlacement(transaction, this.workerInstanceId, partyId, preparation))
      )
        return { acquired: false };
      const reservation = sql`${partyOwnership.transferId} IS NOT NULL AND ${partyOwnership.leaseToken} IS NULL
      AND ${partyOwnership.workerInstanceId} = ${this.workerInstanceId} AND ${partyOwnership.expiresAt} > clock_timestamp()`;
      const [row] = await transaction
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
            generation: sql`CASE WHEN ${reservation} THEN ${partyOwnership.generation} ELSE ${partyOwnership.generation} + 1 END`,
            transferId: sql`CASE WHEN ${reservation} THEN ${partyOwnership.transferId} ELSE NULL END`,
            expiresAt: this.expiresIn(ttl),
          },
          setWhere: sql`(${reservation} OR (${partyOwnership.leaseToken} IS NULL AND ${partyOwnership.transferId} IS NULL) OR ${partyOwnership.expiresAt} <= clock_timestamp())
        AND ${partyOwnership.generation} < 9007199254740991`,
        })
        .returning({ generation: partyOwnership.generation });
      return row ? { acquired: true, fencingToken: row.generation } : { acquired: false };
    });
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    const { partyId } = decodePartyLeaseKey(key);
    this.validate(partyId, ttl);
    const rows = await this.database
      .update(partyOwnership)
      .set({ expiresAt: this.expiresIn(ttl) })
      .where(this.heldBy(partyId, owner))
      .returning({ partyId: partyOwnership.partyId });
    return rows.length === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const { partyId } = decodePartyLeaseKey(key);
    this.validate(partyId);
    // Retain the row and its generation permanently; releases never reset authority.
    const rows = await this.database
      .update(partyOwnership)
      .set({ workerInstanceId: null, leaseToken: null, transferId: null })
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
