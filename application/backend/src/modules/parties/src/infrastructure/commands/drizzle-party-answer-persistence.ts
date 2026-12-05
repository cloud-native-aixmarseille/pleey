import { createHash } from 'node:crypto';
import type { Database } from '@pleey/backend-database/runtime';
import {
  authSessions,
  identityRetirements,
  parties,
  partyCommandReceipts,
  partyParticipants,
  roundExecutions,
  scores,
  users,
} from '@pleey/backend-database/schema';
import { isDomainError, OperationalError } from '@pleey/backend-primitives/errors';
import { PartyCommandKind, PartyParticipantStatus, PartyStatus } from '@pleey/domain/party';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type {
  AcceptedPartyAnswer,
  PartyAnswerPersistence,
  PartyAnswerReceipt,
  SubmitPartyAnswer,
} from '../../application/player/ports/party-answer-persistence.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { PartyAnswerPolicy } from '../../domain/player/services/party-answer-policy.js';
import type { PartyStageCatalogEntry } from '../../domain/types/shared/entities/party-stage-catalog-entry.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';

/** An ordered batch shares SQL reads/commit, while every command keeps its own authority, policy and receipt. */
export class DrizzlePartyAnswerPersistence implements PartyAnswerPersistence {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyAnswerPolicy,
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
      const sessions = await transaction
        .select({ id: authSessions.id, userId: authSessions.userId, expiresAt: authSessions.expiresAt })
        .from(authSessions)
        .innerJoin(users, eq(users.id, authSessions.userId))
        .leftJoin(identityRetirements, eq(identityRetirements.userId, users.id))
        .where(
          and(
            inArray(authSessions.id, [...new Set(inputs.map((input) => input.actor.sessionId))]),
            eq(users.banned, false),
            isNull(users.deletedAt),
            isNull(identityRetirements.userId),
          ),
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
      const sessionsById = new Map(
        sessions
          .filter((session) => session.expiresAt.getTime() > nowMs)
          .map((session) => [session.id, session.userId]),
      );
      const participantsById = new Map(participants.map((participant) => [participant.id, participant]));
      const receiptsByKey = new Map(
        receipts.map((receipt) => [
          `${receipt.actorScope}:${receipt.commandId}`,
          { payloadHash: receipt.payloadHash, outcome: receipt.outcome as PartyAnswerReceipt },
        ]),
      );
      const scoreByParticipant = new Map<string, typeof scores.$inferInsert>(
        previousScores.map((score) => [score.participantId, score]),
      );
      const changedParticipants = new Set<string>();
      const newReceipts: (typeof partyCommandReceipts.$inferInsert)[] = [];
      let revision = party.revision;
      const results = inputs.map((input): PromiseSettledResult<AcceptedPartyAnswer> => {
        try {
          const actor = input.actor;
          if (sessionsById.get(actor.sessionId) !== actor.userId)
            throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
          const participant = participantsById.get(actor.participantId);
          if (
            !participant ||
            participant.userId !== actor.userId ||
            ![PartyParticipantStatus.ADMITTED, PartyParticipantStatus.FINISHED].includes(participant.status)
          )
            throw new PartyCommandNotAvailableError({ reason: 'membershipRevoked' });
          const scope = `participant:${actor.participantId}`;
          const key = `${scope}:${input.commandId}`;
          const hash = createHash('sha256')
            .update(JSON.stringify(['answer', input.roundExecutionId, input.selectedActionId]))
            .digest('hex');
          const existing = receiptsByKey.get(key);
          if (existing) {
            if (existing.payloadHash !== hash) throw new PartyCommandNotAvailableError({ reason: 'commandIdConflict' });
            return { status: 'fulfilled', value: { receipt: existing.outcome, replayed: true } };
          }
          if (
            participant.controllerId !== actor.controllerId ||
            participant.controllerGeneration !== actor.controllerGeneration
          )
            throw new PartyCommandNotAvailableError({ reason: 'controllerChanged' });
          if (
            !playedStage ||
            !participant.activePlayerClaim ||
            !round ||
            party.currentRoundExecutionId !== input.roundExecutionId
          )
            throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-answer-persistence' });
          if (playedStage.id !== round.stageId) throw new OperationalError('PLAYED_CONTENT_MISMATCH');
          const previous = scoreByParticipant.get(participant.id);
          const result = this.policy.evaluate(playedStage, input.selectedActionId, {
            partyStatus: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus],
            partyPhase: party.phase,
            roundState: round.state,
            scoringExcluded: round.scoringExcluded,
            openedAtMs: round.openedAt?.getTime() ?? null,
            closesAtMs: round.closesAt?.getTime() ?? null,
            nowMs,
            alreadyAnswered: Boolean(previous),
            allowOptionChange:
              (party.settings as { allowOptionChangeAfterVoting?: boolean }).allowOptionChangeAfterVoting === true,
          });
          const receipt: PartyAnswerReceipt = {
            kind: PartyCommandKind.ANSWER,
            commandId: input.commandId,
            roundExecutionId: round.id,
            selectedActionId: input.selectedActionId,
            revision: ++revision,
          };
          receiptsByKey.set(key, { payloadHash: hash, outcome: receipt });
          newReceipts.push({
            partyId: party.id,
            actorScope: scope,
            commandId: input.commandId,
            payloadHash: hash,
            outcome: receipt,
          });
          scoreByParticipant.set(participant.id, {
            partyId: party.id,
            participantId: participant.id,
            roundExecutionId: round.id,
            selectedActionId: input.selectedActionId,
            ...result,
          });
          changedParticipants.add(participant.id);
          return {
            status: 'fulfilled',
            value: {
              receipt,
              replayed: false,
              projection: {
                participantId: participant.id,
                previousActionId: previous?.selectedActionId ?? null,
                selectedActionId: input.selectedActionId,
                points: result.points,
                outcome: result.outcome,
              },
            },
          };
        } catch (error) {
          if (!isDomainError(error)) throw error;
          return { status: 'rejected', reason: error };
        }
      });
      if (newReceipts.length) {
        await transaction
          .insert(scores)
          .values(
            [...changedParticipants].map((id) => {
              const score = scoreByParticipant.get(id);
              if (!score) throw new OperationalError('ACCEPTED_ANSWER_SCORE_MISSING');
              return score;
            }),
          )
          .onConflictDoUpdate({
            target: [scores.roundExecutionId, scores.participantId],
            set: {
              selectedActionId: sql`excluded.selected_action_id`,
              points: sql`excluded.points`,
              outcome: sql`excluded.outcome`,
              scoringFacts: sql`excluded.scoring_facts`,
            },
          });
        await transaction.update(parties).set({ revision }).where(eq(parties.id, party.id));
        await transaction.insert(partyCommandReceipts).values(newReceipts);
      }
      return results;
    });
  }
}
