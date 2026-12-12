import type { Database } from '@pleey/backend-database/runtime';
import { parties, partyParticipants, partyTransfers, users } from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  PartyReattachmentReadiness,
  type PartyReattachmentReady,
} from '../../application/lifecycle/ports/party-reattachment-readiness.js';
import { PartyReattachmentBatch } from '../../application/lifecycle/services/party-reattachment-batch.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

export class DrizzlePartyReattachmentReadiness extends PartyReattachmentReadiness {
  constructor(
    private readonly database: Database,
    private readonly batch: PartyReattachmentBatch,
    private readonly sessions: DrizzleSessionAccess,
    private readonly mapper: LifecycleRecordMapper,
  ) {
    super();
  }

  async confirm(authority: PartyAuthority, inputs: readonly PartyReattachmentReady[]) {
    if (!inputs.length) return [];
    return this.database.transaction(async (transaction) => {
      const userIds = [...new Set(inputs.map(({ actor }) => actor.userId))].sort();
      const operationIds = [...new Set(inputs.map(({ operationId }) => operationId))];
      await transaction
        .select({ id: users.id })
        .from(users)
        .where(sql`${users.id} = ANY(${sql.param(userIds)}::uuid[])`)
        .orderBy(users.id)
        .for('share');
      await lockPartyAuthority(transaction, authority, 'update');
      const records = await transaction
        .select()
        .from(partyTransfers)
        .where(
          and(
            eq(partyTransfers.partyId, authority.partyId),
            sql`${partyTransfers.id} = ANY(${sql.param(operationIds)}::uuid[])`,
          ),
        )
        .orderBy(partyTransfers.id)
        .for('update');
      const [party] = await transaction
        .select({
          hostId: parties.hostId,
          hostControllerId: parties.hostControllerId,
          hostControllerGeneration: parties.hostControllerGeneration,
        })
        .from(parties)
        .where(and(eq(parties.id, authority.partyId), isNull(parties.deletedAt)))
        .for('share');
      const participants = await transaction
        .select({
          id: partyParticipants.id,
          userId: partyParticipants.userId,
          status: partyParticipants.status,
          controllerId: partyParticipants.controllerId,
          controllerGeneration: partyParticipants.controllerGeneration,
        })
        .from(partyParticipants)
        .where(
          and(
            eq(partyParticipants.partyId, authority.partyId),
            sql`${partyParticipants.userId} = ANY(${sql.param(userIds)}::uuid[])`,
          ),
        )
        .for('share');
      const sessions = await this.sessions.read(
        transaction,
        inputs.map(({ actor }) => actor.sessionId),
      );
      const checkedAt = await lockPartyAuthority(transaction, authority, 'update');
      const decision = this.batch.decide(authority, inputs, {
        party,
        participants,
        sessionUsers: sessions.currentUserIds(checkedAt),
        transfers: records.map((record) => this.mapper.transfer(record)),
      });
      for (const transfer of decision.transfers)
        await transaction
          .update(partyTransfers)
          .set({ controllers: transfer.controllers })
          .where(eq(partyTransfers.id, transfer.id));
      return decision.results;
    });
  }
}
