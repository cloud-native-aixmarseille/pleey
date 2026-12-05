import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  authAccounts,
  authSessions,
  identityRetirements,
  identityTransfers,
  organizationMembers,
  parties,
  partyParticipants,
  users,
} from '@pleey/backend-database/schema';
import { jobTransaction, type PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { and, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import type {
  ExpiringParticipation,
  GuestRetirement,
  GuestRetirementOperation,
} from '../application/maintenance/ports/guest-retirement.js';
import { GuestRetirementPolicy } from '../domain/services/guest-retirement-policy.js';
import { IdentityTransferPolicy } from '../domain/services/identity-transfer-policy.js';
import { GUEST_RETIREMENT_QUEUE } from './identity-job-queues.js';

/** Native identity records are retired only after the game boundary releases their authority. */
export class DrizzleGuestRetirement implements GuestRetirement {
  constructor(
    private readonly database: Database,
    private readonly jobs: PgBoss,
    private readonly policy: GuestRetirementPolicy,
  ) {}

  async reconcilePending(limit: number): Promise<void> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new OperationalError('INVALID_RETIREMENT_BATCH');
    const pending = await this.database
      .select()
      .from(identityRetirements)
      .orderBy(identityRetirements.createdAt, identityRetirements.userId)
      .limit(limit);
    for (const operation of pending) {
      await this.database.transaction(async (transaction) => {
        if (!(await this.lockOperation(transaction, operation))) return;
        const db = jobTransaction(transaction);
        const [job] = await this.jobs.findJobs(GUEST_RETIREMENT_QUEUE, { id: operation.operationId, db });
        if (!job) {
          const accepted = await this.jobs.send(
            GUEST_RETIREMENT_QUEUE,
            { version: 1, ...operation },
            { id: operation.operationId, db },
          );
          if (!accepted) throw new OperationalError('GUEST_RETIREMENT_NOT_ACCEPTED');
        } else if (job.state === 'failed') {
          await this.jobs.retry(GUEST_RETIREMENT_QUEUE, operation.operationId, { db });
        }
      });
    }
  }

  async acceptCandidates(limit: number): Promise<number> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new OperationalError('INVALID_RETIREMENT_BATCH');
    const candidates = await this.database
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          this.eligibility(),
          notExists(this.database.select().from(identityRetirements).where(eq(identityRetirements.userId, users.id))),
        ),
      )
      .orderBy(users.createdAt, users.id)
      .limit(limit);
    let accepted = 0;
    for (const candidate of candidates) {
      const created = await this.database.transaction(async (transaction) => {
        await transaction.select({ id: users.id }).from(users).where(eq(users.id, candidate.id)).for('update');
        const {
          rows: [facts],
        } = await transaction.execute<{
          anonymous: boolean;
          deleted: boolean;
          createdAtMs: number;
          nowMs: number;
          protectedTransfer: boolean;
          activeSession: boolean;
          activeOrRecentParty: boolean;
        }>(sql`
          SELECT coalesce(${users.isAnonymous}, false) AS "anonymous", ${users.deletedAt} IS NOT NULL AS "deleted",
            floor(extract(epoch from ${users.createdAt}) * 1000)::bigint AS "createdAtMs",
            floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS "nowMs",
            EXISTS (SELECT 1 FROM ${identityTransfers} WHERE ${identityTransfers.sourceUserId} = ${users.id}
              AND ${inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates)}) AS "protectedTransfer",
            EXISTS (SELECT 1 FROM ${authSessions} WHERE ${authSessions.userId} = ${users.id}
              AND ${authSessions.expiresAt} > clock_timestamp()) AS "activeSession",
            EXISTS (SELECT 1 FROM ${partyParticipants} JOIN ${parties} ON ${parties.id} = ${partyParticipants.partyId}
              WHERE ${partyParticipants.userId} = ${users.id}
                AND (${parties.endedAt} IS NULL OR ${parties.endedAt} > clock_timestamp() - ${GuestRetirementPolicy.graceMs} * interval '1 millisecond')) AS "activeOrRecentParty"
          FROM ${users} WHERE ${users.id} = ${candidate.id}`);
        if (
          !facts ||
          !this.policy.eligible({ ...facts, createdAtMs: Number(facts.createdAtMs), nowMs: Number(facts.nowMs) })
        )
          return false;
        await this.assertNoAccountOwnership(transaction, candidate.id);
        const [operation] = await transaction
          .insert(identityRetirements)
          .values({ userId: candidate.id })
          .onConflictDoNothing()
          .returning();
        if (!operation) return false;
        const acceptedJob = await this.jobs.send(
          GUEST_RETIREMENT_QUEUE,
          {
            version: 1,
            userId: operation.userId,
            operationId: operation.operationId,
            generation: operation.generation,
          },
          { id: operation.operationId, db: jobTransaction(transaction) },
        );
        if (!acceptedJob) throw new OperationalError('GUEST_RETIREMENT_NOT_ACCEPTED');
        return true;
      });
      if (created) accepted++;
    }
    return accepted;
  }

  async pending(operation: GuestRetirementOperation): Promise<readonly ExpiringParticipation[] | null> {
    return this.database.transaction(async (transaction) => {
      if (!(await this.lockOperation(transaction, operation))) return null;
      await this.assertNoAccountOwnership(transaction, operation.userId);
      await this.assertNoProtectedTransfer(transaction, operation.userId);
      // Ended history has no live room. Detaching it must not fabricate a gameplay Leave.
      await transaction
        .update(partyParticipants)
        .set({ userId: null, activePlayerClaim: false, controllerId: null })
        .where(
          and(
            eq(partyParticipants.userId, operation.userId),
            inArray(
              partyParticipants.partyId,
              transaction.select({ id: parties.id }).from(parties).where(sql`${parties.endedAt} IS NOT NULL`),
            ),
          ),
        );
      const active = await transaction
        .select({ partyId: partyParticipants.partyId, participantId: partyParticipants.id })
        .from(partyParticipants)
        .where(eq(partyParticipants.userId, operation.userId))
        .orderBy(partyParticipants.partyId, partyParticipants.id)
        .limit(100);
      return active.map((participation) => ({ ...operation, ...participation }));
    });
  }

  async finish(operation: GuestRetirementOperation): Promise<void> {
    await this.database.transaction(async (transaction) => {
      if (!(await this.lockOperation(transaction, operation))) return;
      await this.assertNoAccountOwnership(transaction, operation.userId);
      await this.assertNoProtectedTransfer(transaction, operation.userId);
      const [binding] = await transaction
        .select({ id: partyParticipants.id })
        .from(partyParticipants)
        .where(eq(partyParticipants.userId, operation.userId))
        .limit(1);
      if (binding) throw new OperationalError('GUEST_RETIREMENT_PARTICIPATION_PENDING');
      await transaction.delete(authSessions).where(eq(authSessions.userId, operation.userId));
      await transaction
        .update(identityTransfers)
        .set({ sourceUserId: null })
        .where(eq(identityTransfers.sourceUserId, operation.userId));
      await transaction.delete(identityRetirements).where(eq(identityRetirements.userId, operation.userId));
      await transaction.delete(users).where(and(eq(users.id, operation.userId), eq(users.isAnonymous, true)));
    });
  }

  /** Bounded candidate prefilter; eligibility is decided again from fresh facts under the user lock. */
  private eligibility() {
    return and(
      eq(users.isAnonymous, true),
      isNull(users.deletedAt),
      sql`${users.createdAt} <= clock_timestamp() - ${GuestRetirementPolicy.graceMs} * interval '1 millisecond'`,
      notExists(
        this.database
          .select()
          .from(identityTransfers)
          .where(
            and(
              eq(identityTransfers.sourceUserId, users.id),
              inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates),
            ),
          ),
      ),
      sql`(
        NOT EXISTS (SELECT 1 FROM ${authSessions} WHERE ${authSessions.userId} = ${users.id} AND ${authSessions.expiresAt} > clock_timestamp())
        OR NOT EXISTS (
          SELECT 1 FROM ${partyParticipants} JOIN ${parties} ON ${parties.id} = ${partyParticipants.partyId}
          WHERE ${partyParticipants.userId} = ${users.id}
            AND (${parties.endedAt} IS NULL OR ${parties.endedAt} > clock_timestamp() - ${GuestRetirementPolicy.graceMs} * interval '1 millisecond')
        )
      )`,
    );
  }

  private async lockOperation(transaction: DatabaseTransaction, operation: GuestRetirementOperation): Promise<boolean> {
    const [user] = await transaction
      .select({ id: users.id, anonymous: users.isAnonymous })
      .from(users)
      .where(eq(users.id, operation.userId))
      .for('update');
    if (!user) return false;
    const [current] = await transaction
      .select()
      .from(identityRetirements)
      .where(eq(identityRetirements.userId, operation.userId))
      .for('update');
    if (!current || current.operationId !== operation.operationId || current.generation !== operation.generation)
      return false;
    if (!user.anonymous) throw new OperationalError('GUEST_RETIREMENT_REGISTERED_IDENTITY');
    return true;
  }

  private async assertNoProtectedTransfer(transaction: DatabaseTransaction, userId: string): Promise<void> {
    const [transfer] = await transaction
      .select({ id: identityTransfers.id })
      .from(identityTransfers)
      .where(
        and(
          eq(identityTransfers.sourceUserId, userId),
          inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates),
        ),
      )
      .limit(1);
    if (transfer) throw new OperationalError('GUEST_RETIREMENT_TRANSFER_PROTECTED');
  }

  private async assertNoAccountOwnership(transaction: DatabaseTransaction, userId: string): Promise<void> {
    const [violation] = await transaction
      .execute(sql`
      SELECT 1 WHERE EXISTS (SELECT 1 FROM ${authAccounts} WHERE ${authAccounts.userId} = ${userId})
        OR EXISTS (SELECT 1 FROM ${parties} WHERE ${parties.hostId} = ${userId})
        OR EXISTS (SELECT 1 FROM ${organizationMembers} WHERE ${organizationMembers.userId} = ${userId})
    `)
      .then((result) => result.rows);
    if (violation) throw new OperationalError('GUEST_RETIREMENT_OWNERSHIP_INVARIANT');
  }
}
