import type { Database } from '@pleey/backend-database/runtime';
import {
  parties,
  partyCommandReceipts,
  partyParticipants,
  partyTransfers,
  users,
} from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { PartyStatus } from '@pleey/domain/party';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type {
  PartyAdmission,
  PartyAdmissionChallenge,
  PartyAttachmentInput,
  PartyAttachmentRequest,
  PartyAttachmentResult,
} from '../../application/player/ports/party-admission.js';
import { PartyAdmissionBatch } from '../../application/player/services/party-admission-batch.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { PartyAdmissionPolicy } from '../../domain/player/services/party-admission-policy.js';
import { LifecycleRecordMapper } from '../lifecycle/lifecycle-record.mapper.js';
import { readControllerContinuations } from '../lifecycle/read-controller-continuations.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';

export class DrizzlePartyAdmission implements PartyAdmission {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyAdmissionPolicy,
    private readonly batch: PartyAdmissionBatch,
    private readonly sessionAccess: DrizzleSessionAccess,
    private readonly lifecycle: LifecycleRecordMapper,
  ) {}

  async inspect(partyId: string, input: PartyAttachmentInput): Promise<PartyAdmissionChallenge> {
    const [party] = await this.database
      .select({
        hash: parties.passwordHash,
        private: parties.isPrivate,
        hostId: parties.hostId,
        participantStatus: partyParticipants.status,
      })
      .from(parties)
      .leftJoin(
        partyParticipants,
        and(eq(partyParticipants.partyId, parties.id), eq(partyParticipants.userId, input.identity.userId)),
      )
      .where(and(eq(parties.id, partyId), isNull(parties.deletedAt)));
    if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-admission' });
    return this.policy.challenge({
      hostId: party.hostId,
      userId: input.identity.userId,
      requestedRole: input.role,
      isPrivate: party.private,
      passwordHash: party.hash,
      participantStatus: party.participantStatus,
    });
  }

  async attachBatch(
    requests: readonly PartyAttachmentRequest[],
  ): Promise<readonly PromiseSettledResult<PartyAttachmentResult>[]> {
    if (!requests.length) return [];
    const authority = requests[0].authority;
    if (
      requests.some(
        (request) =>
          request.authority.partyId !== authority.partyId ||
          request.authority.workerInstanceId !== authority.workerInstanceId ||
          request.authority.generation !== authority.generation ||
          request.authority.leaseToken !== authority.leaseToken,
      )
    )
      throw new OperationalError('PARTY_BATCH_AUTHORITY_MISMATCH');
    return this.database.transaction(async (transaction) => {
      const userIds = [...new Set(requests.map(({ input }) => input.identity.userId))].sort();
      // Exclusive, sorted identity locks also serialize claims across different party owners.
      await transaction
        .select({ id: users.id })
        .from(users)
        .where(sql`${users.id} = ANY(${sql.param(userIds)}::uuid[])`)
        .orderBy(users.id)
        .for('update');
      await lockPartyAuthority(transaction, authority);
      const [party] = await transaction
        .select({
          id: parties.id,
          hostId: parties.hostId,
          status: parties.status,
          revision: parties.revision,
          hostControllerId: parties.hostControllerId,
          hostControllerGeneration: parties.hostControllerGeneration,
          isPrivate: parties.isPrivate,
          passwordHash: parties.passwordHash,
          passwordResetRequired: parties.passwordResetRequired,
          settings: parties.settings,
        })
        .from(parties)
        .where(and(eq(parties.id, authority.partyId), isNull(parties.deletedAt)))
        .for('update');
      if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-admission' });
      const sessions = await this.sessionAccess.read(
        transaction,
        requests.map(({ input }) => input.identity.sessionId),
      );
      const receipts = await transaction
        .select()
        .from(partyCommandReceipts)
        .where(
          and(
            eq(partyCommandReceipts.partyId, party.id),
            sql`${partyCommandReceipts.commandId} = ANY(${sql.param(requests.map(({ input }) => input.commandId))}::uuid[])`,
          ),
        );
      const participants = await transaction
        .select()
        .from(partyParticipants)
        .where(
          and(
            eq(partyParticipants.partyId, party.id),
            sql`${partyParticipants.userId} = ANY(${sql.param(userIds)}::uuid[])`,
          ),
        )
        .orderBy(partyParticipants.id)
        .for('update');
      const activeClaims = await transaction
        .select({ userId: partyParticipants.userId, partyId: partyParticipants.partyId })
        .from(partyParticipants)
        .where(
          and(
            sql`${partyParticipants.userId} = ANY(${sql.param(userIds)}::uuid[])`,
            eq(partyParticipants.activePlayerClaim, true),
          ),
        );
      const transferRecords = await readControllerContinuations(
        transaction,
        authority,
        requests.flatMap(({ input }) => (input.reconnectionProof ? [input.reconnectionProof] : [])),
      );
      const transfers = transferRecords.map((record) => this.lifecycle.transfer(record));
      const checkedAt = await lockPartyAuthority(transaction, authority);
      const usersBySession = new Map(
        requests.flatMap(({ input }) => {
          const user = sessions.current(input.identity, checkedAt);
          return user ? [[input.identity.sessionId, user] as const] : [];
        }),
      );
      const decision = this.batch.decide(requests, {
        party: { ...party, status: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus] },
        usersBySession,
        participants,
        receipts,
        activeClaims,
        transfers,
        candidateParticipantIds: requests.map(() => uuidv7()),
      });
      if (decision.admissions.length)
        await transaction
          .insert(partyParticipants)
          .values(decision.admissions)
          .onConflictDoUpdate({
            target: partyParticipants.id,
            set: {
              status: sql`excluded.status`,
              activePlayerClaim: sql`excluded.active_player_claim`,
              controllerId: sql`excluded.controller_id`,
              controllerGeneration: sql`excluded.controller_generation`,
              displayName: sql`excluded.display_name`,
              avatarSeed: sql`excluded.avatar_seed`,
              departureReason: sql`excluded.departure_reason`,
              departedAt: sql`excluded.departed_at`,
            },
          });
      if (decision.controllers.size)
        await transaction.execute(sql`
        UPDATE ${partyParticipants} AS participant SET controller_id = accepted."controllerId"
        FROM jsonb_to_recordset(${JSON.stringify([...decision.controllers].map(([id, controllerId]) => ({ id, controllerId })))}::jsonb)
          AS accepted(id uuid, "controllerId" text)
        WHERE participant.id = accepted.id AND participant.party_id = ${party.id}`);
      if (decision.transfers.length)
        await transaction.execute(sql`
        UPDATE ${partyTransfers} AS transfer SET controllers = accepted.controllers
        FROM jsonb_to_recordset(${JSON.stringify(decision.transfers.map(({ id, controllers }) => ({ id, controllers })))}::jsonb)
          AS accepted(id uuid, controllers jsonb)
        WHERE transfer.id = accepted.id AND transfer.party_id = ${party.id}`);
      if (decision.party.revision !== party.revision || decision.party.hostControllerId !== party.hostControllerId)
        await transaction
          .update(parties)
          .set({
            revision: decision.party.revision,
            hostControllerId: decision.party.hostControllerId,
            hostControllerGeneration: decision.party.hostControllerGeneration,
          })
          .where(eq(parties.id, party.id));
      if (decision.receipts.length) await transaction.insert(partyCommandReceipts).values(decision.receipts);
      return decision.results;
    });
  }
}
