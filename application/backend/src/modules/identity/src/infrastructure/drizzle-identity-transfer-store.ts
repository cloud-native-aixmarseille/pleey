import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  authSessions,
  identityRetirements,
  identityTransfers,
  partyParticipants,
  users,
} from '@pleey/backend-database/schema';
import { jobTransaction, type PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { IdentityTransferChoice, IdentityTransferState } from '@pleey/domain/identity';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { IdentityTransferStore } from '../application/linking/ports/identity-transfer.js';
import { IdentityTransferPolicy } from '../domain/services/identity-transfer-policy.js';
import {
  type IdentityAuthority,
  type IdentityTransferAction,
  type IdentityTransferView,
  type VerifiedIdentityTransfer,
} from '../domain/types/identity-transfer.js';

import { IDENTITY_TRANSFER_QUEUE } from './identity-job-queues.js';
import { identityTransferView } from './identity-transfer-record.js';

type TransferRecord = typeof identityTransfers.$inferSelect;

export class DrizzleIdentityTransferStore implements IdentityTransferStore {
  constructor(
    private readonly database: Database,
    private readonly jobs: PgBoss,
    private readonly policy: IdentityTransferPolicy,
  ) {}

  async prepare(authority: IdentityAuthority, intentId: string): Promise<IdentityTransferView> {
    return this.database.transaction(async (transaction) => {
      const [source] = await transaction.select().from(users).where(eq(users.id, authority.userId)).for('update');
      await this.assertSession(transaction, authority);
      if (!source?.isAnonymous) throw new OperationalError('GUEST_LINK_SOURCE_REQUIRED');
      const [existing] = await transaction.select().from(identityTransfers).where(eq(identityTransfers.id, intentId));
      if (existing) {
        if (existing.sourceUserId !== authority.userId || existing.sourceSessionId !== authority.sessionId)
          throw new OperationalError('IDENTITY_TRANSFER_CONFLICT');
        return identityTransferView(existing);
      }
      const [active] = await transaction
        .select({ id: identityTransfers.id })
        .from(identityTransfers)
        .where(
          and(
            eq(identityTransfers.sourceUserId, authority.userId),
            inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates),
          ),
        )
        .limit(1);
      if (active) throw new OperationalError('IDENTITY_TRANSFER_ALREADY_ACTIVE');
      const [intent] = await transaction
        .insert(identityTransfers)
        .values({
          id: intentId,
          sourceIdentityId: authority.userId,
          sourceUserId: authority.userId,
          sourceSessionId: authority.sessionId,
          expiresAt: sql`clock_timestamp() + interval '1 hour'`,
        })
        .returning();
      return identityTransferView(intent);
    });
  }

  async verify(proof: VerifiedIdentityTransfer): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await this.lockUsers(transaction, [proof.source.userId, proof.target.userId]);
      await this.assertSession(transaction, proof.source);
      await this.assertSession(transaction, proof.target);
      const [intent] = await transaction
        .select()
        .from(identityTransfers)
        .where(eq(identityTransfers.id, proof.intentId))
        .for('update');
      if (
        !intent ||
        intent.sourceUserId !== proof.source.userId ||
        intent.sourceSessionId !== proof.source.sessionId ||
        (intent.targetUserId !== null && intent.targetUserId !== proof.target.userId)
      )
        throw new OperationalError('IDENTITY_TRANSFER_CONFLICT');
      const [target] = await transaction
        .select({ anonymous: users.isAnonymous })
        .from(users)
        .where(eq(users.id, proof.target.userId));
      if (!target || target.anonymous || proof.source.userId === proof.target.userId)
        throw new OperationalError('REGISTERED_LINK_TARGET_REQUIRED');
      if (intent.state !== IdentityTransferState.PREPARED) {
        if (
          [
            IdentityTransferState.VERIFIED,
            IdentityTransferState.APPLYING,
            IdentityTransferState.NEEDS_DECISION,
            IdentityTransferState.COMPLETED,
          ].includes(intent.state)
        )
          return;
        throw new OperationalError('IDENTITY_TRANSFER_EXPIRED');
      }
      const [verified] = await transaction
        .update(identityTransfers)
        .set({
          targetUserId: proof.target.userId,
          targetSessionId: proof.target.sessionId,
          state: IdentityTransferState.VERIFIED,
          verifiedAt: sql`clock_timestamp()`,
          expiresAt: sql`clock_timestamp() + interval '24 hours'`,
          generation: sql`${identityTransfers.generation} + 1`,
        })
        .where(and(eq(identityTransfers.id, intent.id), sql`${identityTransfers.expiresAt} > clock_timestamp()`))
        .returning();
      if (!verified) throw new OperationalError('IDENTITY_TRANSFER_EXPIRED');
      await this.dispatch(transaction, verified);
    });
  }

  async read(authority: IdentityAuthority, intentId: string): Promise<IdentityTransferView> {
    return this.database.transaction(async (transaction) => {
      const intent = await this.lockTransfer(transaction, intentId);
      await this.authorize(transaction, intent, authority);
      return identityTransferView(intent);
    });
  }

  async decide(
    authority: IdentityAuthority,
    intentId: string,
    generation: number,
    choice: IdentityTransferChoice,
  ): Promise<IdentityTransferView> {
    return this.database.transaction(async (transaction) => {
      const intent = await this.lockTransfer(transaction, intentId);
      await this.authorize(transaction, intent, authority);
      const view = identityTransferView(intent);
      const decision = this.policy.decide(view, generation, choice);
      if (!decision) throw new OperationalError('IDENTITY_TRANSFER_DECISION_CHANGED');
      const [current] = await transaction
        .select({ expired: sql<boolean>`${identityTransfers.expiresAt} <= clock_timestamp()` })
        .from(identityTransfers)
        .where(eq(identityTransfers.id, intentId));
      if (current.expired) throw new OperationalError('IDENTITY_TRANSFER_EXPIRED');
      const [accepted] = await transaction
        .update(identityTransfers)
        .set({
          state: decision.state,
          consent: decision.consent,
          ...(decision.terminal ? { terminalAt: sql`clock_timestamp()` } : {}),
          generation: sql`${identityTransfers.generation} + 1`,
        })
        .where(eq(identityTransfers.id, intentId))
        .returning();
      if (!decision.terminal) await this.dispatch(transaction, accepted);
      return identityTransferView(accepted);
    });
  }

  async next(intentId: string): Promise<IdentityTransferAction | null> {
    return this.database.transaction(async (transaction) => {
      const intent = await this.lockTransfer(transaction, intentId);
      if (![IdentityTransferState.VERIFIED, IdentityTransferState.APPLYING].includes(intent.state)) return null;
      if (await this.expireLocked(transaction, intent)) return null;
      if (!intent.sourceUserId || !intent.targetUserId) throw new OperationalError('IDENTITY_TRANSFER_PROOF_MISSING');
      const currentUsers = await transaction
        .select()
        .from(users)
        .where(inArray(users.id, [intent.sourceUserId, intent.targetUserId]));
      const sourceUser = currentUsers.find((user) => user.id === intent.sourceUserId);
      const targetUser = currentUsers.find((user) => user.id === intent.targetUserId);
      if (
        !sourceUser?.isAnonymous ||
        !targetUser ||
        targetUser.isAnonymous ||
        targetUser.banned ||
        targetUser.deletedAt
      )
        throw new OperationalError('IDENTITY_TRANSFER_AUTHORITY_LOST');
      const retiring = await transaction
        .select()
        .from(identityRetirements)
        .where(inArray(identityRetirements.userId, [intent.sourceUserId, intent.targetUserId]));
      if (retiring.length) throw new OperationalError('IDENTITY_RETIRED');
      const [source] = await transaction
        .select()
        .from(partyParticipants)
        .where(eq(partyParticipants.userId, intent.sourceUserId))
        .orderBy(desc(partyParticipants.activePlayerClaim), partyParticipants.admittedAt, partyParticipants.id)
        .limit(1);
      const targets = await transaction
        .select()
        .from(partyParticipants)
        .where(eq(partyParticipants.userId, intent.targetUserId));
      const decision = this.policy.next(identityTransferView(intent), source ?? null, targets);
      await transaction
        .update(identityTransfers)
        .set({
          state: decision.state,
          consent: decision.consent,
          ...(decision.state === IdentityTransferState.COMPLETED ? { terminalAt: sql`clock_timestamp()` } : {}),
          ...(decision.state === IdentityTransferState.NEEDS_DECISION
            ? { generation: sql`${identityTransfers.generation} + 1` }
            : {}),
        })
        .where(eq(identityTransfers.id, intentId));
      if (!decision.action) return null;
      return {
        transferId: intentId,
        generation: intent.generation,
        sourceUserId: intent.sourceUserId,
        targetUserId: intent.targetUserId,
        ...decision.action,
      };
    });
  }

  async expire(limit: number): Promise<number> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new OperationalError('INVALID_TRANSFER_BATCH');
    const candidates = await this.database
      .select({ id: identityTransfers.id })
      .from(identityTransfers)
      .where(
        and(
          inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates),
          sql`${identityTransfers.expiresAt} <= clock_timestamp()`,
        ),
      )
      .orderBy(identityTransfers.expiresAt, identityTransfers.id)
      .limit(limit);
    let expired = 0;
    for (const candidate of candidates) {
      if (
        await this.database.transaction(async (transaction) =>
          this.expireLocked(transaction, await this.lockTransfer(transaction, candidate.id)),
        )
      )
        expired++;
    }
    const removable = this.database
      .select({ id: identityTransfers.id })
      .from(identityTransfers)
      .where(sql`${identityTransfers.terminalAt} < clock_timestamp() - interval '30 days'`)
      .orderBy(identityTransfers.terminalAt, identityTransfers.id)
      .limit(limit);
    await this.database.delete(identityTransfers).where(inArray(identityTransfers.id, removable));
    return expired;
  }

  private async expireLocked(transaction: DatabaseTransaction, intent: TransferRecord): Promise<boolean> {
    const state = this.policy.expiration(identityTransferView(intent));
    if (state === null) return false;
    const [expired] = await transaction
      .update(identityTransfers)
      .set({
        state,
        terminalAt: sql`clock_timestamp()`,
        generation: sql`${identityTransfers.generation} + 1`,
      })
      .where(and(eq(identityTransfers.id, intent.id), sql`${identityTransfers.expiresAt} <= clock_timestamp()`))
      .returning({ id: identityTransfers.id });
    return Boolean(expired);
  }

  private async lockTransfer(transaction: DatabaseTransaction, intentId: string): Promise<TransferRecord> {
    const [found] = await transaction.select().from(identityTransfers).where(eq(identityTransfers.id, intentId));
    if (!found) throw new OperationalError('IDENTITY_TRANSFER_NOT_FOUND');
    await this.lockUsers(
      transaction,
      [found.sourceUserId, found.targetUserId].filter((id): id is string => id !== null),
    );
    const [locked] = await transaction
      .select()
      .from(identityTransfers)
      .where(eq(identityTransfers.id, intentId))
      .for('update');
    if (!locked) throw new OperationalError('IDENTITY_TRANSFER_NOT_FOUND');
    return locked;
  }

  private lockUsers(transaction: DatabaseTransaction, ids: readonly string[]) {
    return ids.length
      ? transaction
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.id, [...ids]))
          .orderBy(users.id)
          .for('update')
      : Promise.resolve([]);
  }

  private async assertSession(transaction: DatabaseTransaction, authority: IdentityAuthority): Promise<void> {
    const [session] = await transaction
      .select({ id: authSessions.id })
      .from(authSessions)
      .innerJoin(users, eq(authSessions.userId, users.id))
      .leftJoin(identityRetirements, eq(identityRetirements.userId, users.id))
      .where(
        and(
          eq(authSessions.id, authority.sessionId),
          eq(authSessions.userId, authority.userId),
          sql`${authSessions.expiresAt} > clock_timestamp()`,
          eq(users.banned, false),
          sql`${users.deletedAt} IS NULL`,
          sql`${identityRetirements.userId} IS NULL`,
        ),
      );
    if (!session) throw new OperationalError('SESSION_REVOKED');
  }

  private async authorize(transaction: DatabaseTransaction, intent: TransferRecord, authority: IdentityAuthority) {
    if (authority.userId !== intent.sourceUserId && authority.userId !== intent.targetUserId)
      throw new OperationalError('UNAUTHORIZED');
    await this.assertSession(transaction, authority);
  }

  private async dispatch(transaction: DatabaseTransaction, intent: TransferRecord) {
    const accepted = await this.jobs.send(
      IDENTITY_TRANSFER_QUEUE,
      { version: 1, transferId: intent.id },
      { db: jobTransaction(transaction) },
    );
    if (!accepted) throw new OperationalError('IDENTITY_TRANSFER_NOT_ACCEPTED');
  }
}
