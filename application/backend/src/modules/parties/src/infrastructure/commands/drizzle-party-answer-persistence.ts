import type { Database } from '@pleey/backend-database/runtime';
import {
  parties,
  partyCommandReceipts,
  partyParticipants,
  roundExecutions,
  scores,
  users,
} from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { PartyStatus } from '@pleey/domain/party';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type {
  AcceptedPartyAnswer,
  PartyAnswerPersistence,
  PartyAnswerReceipt,
  SubmitPartyAnswer,
} from '../../application/player/ports/party-answer-persistence.js';
import { PartyAnswerBatch } from '../../application/player/services/party-answer-batch.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import type { PartyStageCatalogEntry } from '../../domain/types/shared/entities/party-stage-catalog-entry.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';

/** An ordered batch shares SQL reads/commit, while every command keeps its own authority, policy and receipt. */
export class DrizzlePartyAnswerPersistence implements PartyAnswerPersistence {
  constructor(
    private readonly database: Database,
    private readonly batch: PartyAnswerBatch,
    private readonly sessionAccess: DrizzleSessionAccess,
  ) {}

  async acceptBatch(
    inputs: readonly SubmitPartyAnswer[],
    playedStage: PartyStageCatalogEntry | undefined,
  ): Promise<readonly PromiseSettledResult<AcceptedPartyAnswer>[]> {
    if (!inputs.length) return [];
    const authority = inputs[0].authority;
    if (
      inputs.some(
        (input) =>
          input.authority.partyId !== authority.partyId ||
          input.authority.workerInstanceId !== authority.workerInstanceId ||
          input.authority.generation !== authority.generation ||
          input.authority.leaseToken !== authority.leaseToken,
      )
    )
      throw new OperationalError('PARTY_BATCH_AUTHORITY_MISMATCH');
    return this.database.transaction(async (transaction) => {
      const userIds = [...new Set(inputs.map((input) => input.actor.userId))].sort();
      await transaction
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.id, userIds))
        .orderBy(users.id)
        .for('share');
      await lockPartyAuthority(transaction, authority);
      const [party] = await transaction
        .select({
          id: parties.id,
          hostId: parties.hostId,
          hostControllerId: parties.hostControllerId,
          hostControllerGeneration: parties.hostControllerGeneration,
          status: parties.status,
          phase: parties.phase,
          currentRoundExecutionId: parties.currentRoundExecutionId,
          revision: parties.revision,
          settings: parties.settings,
        })
        .from(parties)
        .where(and(eq(parties.id, authority.partyId), isNull(parties.deletedAt)))
        .for('update');
      if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-answer-persistence' });
      const sessions = await this.sessionAccess.read(
        transaction,
        inputs.map((input) => input.actor.sessionId),
      );
      const participants = await transaction
        .select()
        .from(partyParticipants)
        .where(
          and(
            eq(partyParticipants.partyId, party.id),
            inArray(partyParticipants.id, [...new Set(inputs.map((input) => input.actor.participantId))]),
          ),
        )
        .orderBy(partyParticipants.id)
        .for('update');
      const receipts = await transaction
        .select()
        .from(partyCommandReceipts)
        .where(
          and(
            eq(partyCommandReceipts.partyId, party.id),
            inArray(partyCommandReceipts.commandId, [...new Set(inputs.map((input) => input.commandId))]),
          ),
        );
      const [round] = party.currentRoundExecutionId
        ? await transaction
            .select()
            .from(roundExecutions)
            .where(and(eq(roundExecutions.id, party.currentRoundExecutionId), eq(roundExecutions.partyId, party.id)))
            .for('update')
        : [];
      const previousScores = round
        ? await transaction
            .select()
            .from(scores)
            .where(
              and(
                eq(scores.roundExecutionId, round.id),
                inArray(
                  scores.participantId,
                  participants.map((participant) => participant.id),
                ),
              ),
            )
        : [];
      // Time and fencing are checked after blocking reads. All inputs were admitted before this decision point.
      const nowMs = await lockPartyAuthority(transaction, authority);
      const decision = this.batch.decide(inputs, playedStage, {
        party: {
          ...party,
          status: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus],
          allowOptionChange:
            (party.settings as { allowOptionChangeAfterVoting?: boolean }).allowOptionChangeAfterVoting === true,
        },
        sessionUsers: sessions.currentUserIds(nowMs),
        participants,
        round,
        previousScores,
        nowMs,
        receipts: receipts.map((receipt) => ({ ...receipt, outcome: receipt.outcome as PartyAnswerReceipt })),
      });
      if (decision.receipts.length) {
        await transaction
          .insert(scores)
          .values(decision.scores)
          .onConflictDoUpdate({
            target: [scores.roundExecutionId, scores.participantId],
            set: {
              selectedActionId: sql`excluded.selected_action_id`,
              points: sql`excluded.points`,
              outcome: sql`excluded.outcome`,
              scoringFacts: sql`excluded.scoring_facts`,
            },
          });
        await transaction.update(parties).set({ revision: decision.revision }).where(eq(parties.id, party.id));
        await transaction.insert(partyCommandReceipts).values(decision.receipts);
      }
      return decision.results;
    });
  }
}
