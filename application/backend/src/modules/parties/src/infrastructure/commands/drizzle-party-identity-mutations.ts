import { createHash } from 'node:crypto';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { parties, partyCommandReceipts, partyParticipants } from '@pleey/backend-database/schema';
import {
  type ExpiringParticipation,
  type IdentityTransferAction,
  IdentityTransferActionKind,
} from '@pleey/backend-identity/api';
import { IdentityParticipationTransaction } from '@pleey/backend-identity/persistence';

import { OperationalError } from '@pleey/backend-primitives/errors';
import { GameErrorCode } from '@pleey/domain/errors';
import { and, eq, sql } from 'drizzle-orm';
import type { PartyIdentityMutations } from '../../application/shared/ports/party-identity-mutations.js';
import { PartyIdentityMutationPolicy } from '../../domain/player/services/party-identity-mutation-policy.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';

/** Only the authoritative room calls this port, inside the same lane as player and host commands. */
export class DrizzlePartyIdentityMutations implements PartyIdentityMutations {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyIdentityMutationPolicy,
    private readonly identity: IdentityParticipationTransaction,
  ) {}

  async expire(authority: PartyAuthority, operation: ExpiringParticipation): Promise<void> {
    if (authority.partyId !== operation.partyId) throw new OperationalError('PARTY_OPERATION_MISMATCH');
    await this.database.transaction(async (transaction) => {
      if (!(await this.identity.lockExpiration(transaction, operation))) return;
      await lockPartyAuthority(transaction, authority);
      const party = await this.lockParty(transaction, authority.partyId);
      const scope = `retirement:${operation.operationId}`;
      const payload = ['expire', operation.userId, operation.participantId];
      if (await this.replayed(transaction, party.id, scope, operation.participantId, payload)) return;
      const [participant] = await transaction
        .select()
        .from(partyParticipants)
        .where(and(eq(partyParticipants.id, operation.participantId), eq(partyParticipants.partyId, party.id)))
        .for('update');
      await lockPartyAuthority(transaction, authority);
      const decision = this.policy.expiration(operation.userId, participant);
      if (!decision) return;
      await transaction
        .update(partyParticipants)
        .set({ ...decision.values, ...(decision.departed ? { departedAt: sql`clock_timestamp()` } : {}) })
        .where(eq(partyParticipants.id, decision.participantId));
      await this.record(transaction, party, scope, decision.participantId, payload);
    });
  }

  async transfer(authority: PartyAuthority, operation: IdentityTransferAction): Promise<void> {
    const affectedPartyId =
      operation.kind === IdentityTransferActionKind.LEAVE_OTHER_PARTY
        ? operation.target?.partyId
        : operation.source.partyId;
    if (authority.partyId !== affectedPartyId) throw new OperationalError('PARTY_OPERATION_MISMATCH');
    await this.database.transaction(async (transaction) => {
      const identity = await this.identity.lockTransfer(transaction, operation);
      const scope = `transfer:${identity.id}:${operation.kind}`;
      const payload = [
        operation.kind,
        operation.sourceUserId,
        operation.targetUserId,
        operation.source.id,
        operation.target?.id ?? null,
      ];
      await lockPartyAuthority(transaction, authority);
      const party = await this.lockParty(transaction, authority.partyId);
      if (await this.replayed(transaction, party.id, scope, operation.source.id, payload)) return;
      const [source] = await transaction
        .select()
        .from(partyParticipants)
        .where(
          and(
            eq(partyParticipants.id, operation.source.id),
            eq(partyParticipants.partyId, operation.source.partyId),
            eq(partyParticipants.userId, operation.sourceUserId),
          ),
        );
      const targets = await transaction
        .select()
        .from(partyParticipants)
        .where(eq(partyParticipants.userId, operation.targetUserId));
      await identity.authorize(source, targets);
      await lockPartyAuthority(transaction, authority);
      const decision = this.policy.transfer(party.id, operation, source, targets);
      await transaction
        .update(partyParticipants)
        .set({ ...decision.values, ...(decision.departed ? { departedAt: sql`clock_timestamp()` } : {}) })
        .where(eq(partyParticipants.id, decision.participantId));
      await identity.record(decision.effect);
      await this.record(transaction, party, scope, operation.source.id, payload);
    });
  }

  private async lockParty(transaction: DatabaseTransaction, partyId: string) {
    const [party] = await transaction.select().from(parties).where(eq(parties.id, partyId)).for('update');
    if (!party) throw new OperationalError(GameErrorCode.PARTY_NOT_FOUND);
    return party;
  }

  private fingerprint(payload: readonly (string | null)[]) {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private async replayed(
    transaction: DatabaseTransaction,
    partyId: string,
    scope: string,
    commandId: string,
    payload: readonly (string | null)[],
  ) {
    const [receipt] = await transaction
      .select()
      .from(partyCommandReceipts)
      .where(
        and(
          eq(partyCommandReceipts.partyId, partyId),
          eq(partyCommandReceipts.actorScope, scope),
          eq(partyCommandReceipts.commandId, commandId),
        ),
      );
    if (receipt && receipt.payloadHash !== this.fingerprint(payload))
      throw new OperationalError('IDENTITY_COMMAND_CONFLICT');
    return Boolean(receipt);
  }

  private async record(
    transaction: DatabaseTransaction,
    party: typeof parties.$inferSelect,
    scope: string,
    commandId: string,
    payload: readonly (string | null)[],
  ) {
    await transaction
      .update(parties)
      .set({ revision: party.revision + 1 })
      .where(eq(parties.id, party.id));
    await transaction.insert(partyCommandReceipts).values({
      partyId: party.id,
      actorScope: scope,
      commandId,
      payloadHash: this.fingerprint(payload),
      outcome: { revision: party.revision + 1 },
    });
  }
}
