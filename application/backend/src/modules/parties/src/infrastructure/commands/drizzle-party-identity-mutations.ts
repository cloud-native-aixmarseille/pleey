import { createHash } from 'node:crypto';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  identityRetirements,
  identityTransfers,
  parties,
  partyCommandReceipts,
  partyParticipants,
  users,
} from '@pleey/backend-database/schema';
import {
  type ExpiringParticipation,
  type IdentityTransferAction,
  IdentityTransferActionKind,
  IdentityTransferPolicy,
} from '@pleey/backend-identity/api';

import { OperationalError } from '@pleey/backend-primitives/errors';
import { GameErrorCode } from '@pleey/domain/errors';
import { IdentityTransferEffectKind, IdentityTransferState } from '@pleey/domain/identity';
import { PartyParticipantStatus } from '@pleey/domain/party';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { PartyIdentityMutations } from '../../application/shared/ports/party-identity-mutations.js';
import { PartyDepartureReason } from '../../domain/player/party-departure-reason.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import type { IdentityTransferRecordReader } from './identity-transfer-record-reader.js';

/** Only the authoritative room calls this port, inside the same lane as player and host commands. */
export class DrizzlePartyIdentityMutations implements PartyIdentityMutations {
  constructor(
    private readonly database: Database,
    private readonly policy: Pick<IdentityTransferPolicy, 'conflict' | 'permits' | 'actionKind'>,
    private readonly readTransfer: IdentityTransferRecordReader,
  ) {}

  async expire(authority: PartyAuthority, operation: ExpiringParticipation): Promise<void> {
    if (authority.partyId !== operation.partyId) throw new OperationalError('PARTY_OPERATION_MISMATCH');
    await this.database.transaction(async (transaction) => {
      const [user] = await transaction.select().from(users).where(eq(users.id, operation.userId)).for('update');
      if (!user) return; // A settled retry after final retirement cannot recreate membership.
      const [intent] = await transaction
        .select()
        .from(identityRetirements)
        .where(eq(identityRetirements.userId, user.id))
        .for('update');
      if (
        !intent ||
        intent.operationId !== operation.operationId ||
        intent.generation !== operation.generation ||
        !user.isAnonymous
      ) {
        throw new OperationalError('GUEST_RETIREMENT_AUTHORITY_CHANGED');
      }
      const [transfer] = await transaction
        .select({ id: identityTransfers.id })
        .from(identityTransfers)
        .where(
          and(
            eq(identityTransfers.sourceUserId, user.id),
            inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates),
          ),
        )
        .limit(1);
      if (transfer) throw new OperationalError('GUEST_RETIREMENT_TRANSFER_PROTECTED');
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
      if (!participant || participant.userId !== user.id) return;
      await transaction
        .update(partyParticipants)
        .set({
          userId: null,
          controllerId: null,
          controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
          activePlayerClaim: false,
          ...(participant.status === PartyParticipantStatus.ADMITTED
            ? {
                status: PartyParticipantStatus.LEFT,
                departureReason: PartyDepartureReason.IDENTITY_EXPIRED,
                departedAt: sql`clock_timestamp()`,
              }
            : {}),
        })
        .where(eq(partyParticipants.id, participant.id));
      await this.record(transaction, party, scope, participant.id, payload);
    });
  }

  async transfer(authority: PartyAuthority, operation: IdentityTransferAction): Promise<void> {
    const affectedPartyId =
      operation.kind === IdentityTransferActionKind.LEAVE_OTHER_PARTY
        ? operation.target?.partyId
        : operation.source.partyId;
    if (authority.partyId !== affectedPartyId) throw new OperationalError('PARTY_OPERATION_MISMATCH');
    await this.database.transaction(async (transaction) => {
      const identities = await transaction
        .select()
        .from(users)
        .where(inArray(users.id, [operation.sourceUserId, operation.targetUserId]))
        .orderBy(users.id)
        .for('update');
      const [intent] = await transaction
        .select()
        .from(identityTransfers)
        .where(eq(identityTransfers.id, operation.transferId))
        .for('update');
      if (
        !intent ||
        intent.sourceIdentityId !== operation.sourceUserId ||
        intent.targetUserId !== operation.targetUserId
      ) {
        throw new OperationalError('IDENTITY_TRANSFER_PROOF_MISSING');
      }
      const scope = `transfer:${intent.id}:${operation.kind}`;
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
      const sourceUser = identities.find((user) => user.id === operation.sourceUserId);
      const targetUser = identities.find((user) => user.id === operation.targetUserId);
      const {
        rows: [clock],
      } = await transaction.execute<{ now: number }>(
        sql`SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now`,
      );
      if (
        intent.generation !== operation.generation ||
        ![IdentityTransferState.VERIFIED, IdentityTransferState.APPLYING].includes(intent.state) ||
        intent.expiresAt.getTime() <= Number(clock.now) ||
        !intent.verifiedAt ||
        !intent.targetSessionId ||
        !sourceUser?.isAnonymous ||
        !targetUser ||
        targetUser.isAnonymous ||
        targetUser.banned ||
        targetUser.deletedAt
      ) {
        throw new OperationalError('IDENTITY_TRANSFER_AUTHORITY_CHANGED');
      }
      const retirements = await transaction
        .select()
        .from(identityRetirements)
        .where(
          inArray(
            identityRetirements.userId,
            identities.map((user) => user.id),
          ),
        );
      if (retirements.length) throw new OperationalError('IDENTITY_RETIRED');
      const [source] = await transaction
        .select()
        .from(partyParticipants)
        .where(
          and(
            eq(partyParticipants.id, operation.source.id),
            eq(partyParticipants.partyId, operation.source.partyId),
            eq(partyParticipants.userId, sourceUser.id),
          ),
        );
      if (!source) throw new OperationalError('IDENTITY_TRANSFER_PARTICIPATION_CHANGED');
      const targets = await transaction
        .select()
        .from(partyParticipants)
        .where(eq(partyParticipants.userId, targetUser.id));
      const conflict = this.policy.conflict(source, targets);
      const view = this.readTransfer(intent);
      const kind = this.policy.actionKind(conflict);
      if (
        kind !== operation.kind ||
        (conflict && (!this.policy.permits(view.consent, conflict) || conflict.target.id !== operation.target?.id))
      )
        throw new OperationalError('IDENTITY_TRANSFER_DECISION_CHANGED');
      let effect: { kind: IdentityTransferEffectKind; participantId: string; partyId: string };
      if (kind === IdentityTransferActionKind.TRANSFER) {
        await transaction
          .update(partyParticipants)
          .set({
            userId: targetUser.id,
            controllerId: null,
            controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
          })
          .where(eq(partyParticipants.id, source.id));
        effect = { kind: IdentityTransferEffectKind.TRANSFERRED, participantId: source.id, partyId: source.partyId };
      } else if (kind === IdentityTransferActionKind.KEEP_ACCOUNT) {
        await transaction
          .update(partyParticipants)
          .set({
            userId: null,
            activePlayerClaim: false,
            controllerId: null,
            controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
            ...(source.status === PartyParticipantStatus.ADMITTED
              ? {
                  status: PartyParticipantStatus.LEFT,
                  departureReason: PartyDepartureReason.ACCOUNT_PARTICIPATION_KEPT,
                  departedAt: sql`clock_timestamp()`,
                }
              : {}),
          })
          .where(eq(partyParticipants.id, source.id));
        effect = { kind: IdentityTransferEffectKind.KEPT_ACCOUNT, participantId: source.id, partyId: source.partyId };
      } else {
        const target = targets.find((participant) => participant.id === conflict?.target.id);
        if (!target || target.partyId !== party.id) throw new OperationalError('IDENTITY_TRANSFER_DECISION_CHANGED');
        await transaction
          .update(partyParticipants)
          .set({
            status: PartyParticipantStatus.LEFT,
            departureReason: PartyDepartureReason.IDENTITY_TRANSFER,
            departedAt: sql`clock_timestamp()`,
            activePlayerClaim: false,
            controllerId: null,
            controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
          })
          .where(eq(partyParticipants.id, target.id));
        effect = {
          kind: IdentityTransferEffectKind.LEFT_OTHER_PARTY,
          participantId: target.id,
          partyId: target.partyId,
        };
      }
      await transaction
        .update(identityTransfers)
        .set({ committedEffects: [...view.committedEffects, effect] })
        .where(eq(identityTransfers.id, intent.id));
      await this.record(transaction, party, scope, source.id, payload);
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
