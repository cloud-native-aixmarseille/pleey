import { DatabasePartySettingsMapper } from '@pleey/backend-database/mapping';
import type { Database } from '@pleey/backend-database/runtime';
import {
  games,
  parties,
  partyParticipants,
  predictionPrompts,
  predictions,
  questions,
  quizzes,
  roundExecutions,
  scores,
  users,
} from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { GameType } from '@pleey/domain/game';
import { PartyAnswerOutcome, PartyRoundState, PartyStatus } from '@pleey/domain/party';

import { and, count, eq, isNull, or, sql } from 'drizzle-orm';
import type { PartyProjection, PartyProjectionReader } from '../../application/shared/ports/party-projection-reader.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { persistedPartyLifecycle } from './persisted-party-lifecycle.js';

export class DrizzlePartyProjectionReader implements PartyProjectionReader {
  constructor(
    private readonly database: Database,
    private readonly settings: DatabasePartySettingsMapper,
  ) {}

  async read(authority: PartyAuthority): Promise<PartyProjection> {
    return this.database.transaction(async (transaction) => {
      await lockPartyAuthority(transaction, authority);
      const [party] = await transaction
        .select()
        .from(parties)
        .where(and(eq(parties.id, authority.partyId), isNull(parties.deletedAt)))
        .for('share');
      if (!party) throw new OperationalError('PARTY_RECONSTRUCTION_MISSING');
      const [game] = await transaction
        .select({ title: games.title, type: games.type })
        .from(games)
        .where(eq(games.id, party.gameId));
      const [host] = await transaction
        .select({ name: users.username, id: users.id, avatarMediaId: users.avatarMediaId })
        .from(users)
        .where(eq(users.id, party.hostId));
      if (!game || !host) throw new OperationalError('PARTY_RECONSTRUCTION_INVALID');
      const content = party.playedContent as PlayedPartyContent | null;
      const round = party.currentRoundExecutionId
        ? ((
            await transaction
              .select()
              .from(roundExecutions)
              .where(and(eq(roundExecutions.id, party.currentRoundExecutionId), eq(roundExecutions.partyId, party.id)))
          )[0] ?? null)
        : null;
      const participants = await transaction
        .select({
          id: partyParticipants.id,
          displayName: partyParticipants.displayName,
          avatarSeed: partyParticipants.avatarSeed,
          status: partyParticipants.status,
          userId: users.id,
          avatarMediaId: users.avatarMediaId,
        })
        .from(partyParticipants)
        .leftJoin(users, eq(users.id, partyParticipants.userId))
        .where(eq(partyParticipants.partyId, party.id))
        .orderBy(partyParticipants.admittedAt, partyParticipants.id);
      const totals = await transaction
        .select({
          participantId: scores.participantId,
          points: sql<number>`coalesce(sum(${scores.points}), 0)::bigint`,
          correct: sql<number>`sum(CASE WHEN ${scores.roundExecutionId} IS NULL
          THEN coalesce((${scores.scoringFacts} ->> 'correctStages')::integer, 0)
          WHEN ${scores.outcome} = ${PartyAnswerOutcome.CORRECT} THEN 1 ELSE 0 END)::integer`,
        })
        .from(scores)
        .leftJoin(roundExecutions, eq(roundExecutions.id, scores.roundExecutionId))
        .where(
          and(
            eq(scores.partyId, party.id),
            isNull(scores.deletedAt),
            or(
              isNull(scores.roundExecutionId),
              and(eq(roundExecutions.state, PartyRoundState.CLOSED), eq(roundExecutions.scoringExcluded, false)),
            ),
          ),
        )
        .groupBy(scores.participantId);
      const totalsByParticipant = new Map(totals.map((total) => [total.participantId, total]));
      const answers = round
        ? await transaction
            .select({
              participantId: scores.participantId,
              selectedActionId: scores.selectedActionId,
              points: scores.points,
              outcome: scores.outcome,
            })
            .from(scores)
            .where(and(eq(scores.roundExecutionId, round.id), isNull(scores.deletedAt)))
        : [];
      let stageCount = content?.stages.length ?? 0;
      if (!content) {
        const [result] =
          game.type === 'quiz'
            ? await transaction
                .select({ count: count() })
                .from(questions)
                .innerJoin(quizzes, eq(quizzes.id, questions.quizId))
                .where(and(eq(quizzes.gameId, party.gameId), isNull(questions.deletedAt), isNull(quizzes.deletedAt)))
            : await transaction
                .select({ count: count() })
                .from(predictionPrompts)
                .innerJoin(predictions, eq(predictions.id, predictionPrompts.predictionId))
                .where(
                  and(
                    eq(predictions.gameId, party.gameId),
                    isNull(predictionPrompts.deletedAt),
                    isNull(predictions.deletedAt),
                  ),
                );
        stageCount = result.count;
      }
      const {
        rows: [clock],
      } = await transaction.execute<{ now: number }>(
        sql`SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now`,
      );
      return {
        partyId: party.id,
        pin: party.pin,
        title: game.title,
        hostName: host.name,
        gameType: content?.gameType ?? (game.type === 'quiz' ? GameType.Quiz : GameType.Prediction),
        hostAvatarUri: host.avatarMediaId
          ? `/api/avatars/users/${host.id}?v=${encodeURIComponent(host.avatarMediaId)}`
          : `/api/avatars/guests/preview/${host.id}`,
        status: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus],
        revision: party.revision,
        isPrivate: party.isPrivate,
        passwordResetRequired: party.passwordResetRequired,
        settings: this.settings.toPartySettings(party.settings),
        themeDocument: party.themeDocument,
        content,
        stageCount,
        runtime: persistedPartyLifecycle(party, round, content),
        databaseTimeMs: Number(clock.now),
        round: round ? { id: round.id, state: round.state, scoringExcluded: round.scoringExcluded } : null,
        participants: participants.map((participant) => ({
          id: participant.id,
          status: participant.status,
          avatarUri:
            participant.avatarMediaId && participant.userId
              ? `/api/avatars/users/${participant.userId}?v=${encodeURIComponent(participant.avatarMediaId)}`
              : `/api/avatars/guests/preview/${encodeURIComponent(participant.avatarSeed ?? participant.id)}`,
          displayName: participant.displayName ?? '',
          avatarSeed: participant.avatarSeed ?? participant.id,
          totalScore: Number(totalsByParticipant.get(participant.id)?.points ?? 0),
          correctStages: Number(totalsByParticipant.get(participant.id)?.correct ?? 0),
        })),
        answers,
      };
    });
  }
}
