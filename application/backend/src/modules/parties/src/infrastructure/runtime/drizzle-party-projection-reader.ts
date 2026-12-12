import type { Database } from '@pleey/backend-database/runtime';
import { games, parties, partyParticipants, roundExecutions, scores, users } from '@pleey/backend-database/schema';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { GameType } from '@pleey/domain/game';
import { PartyAnswerOutcome, PartyRoundState, PartySettingsPolicy, PartyStatus } from '@pleey/domain/party';

import { and, eq, getTableColumns, isNull, or, sql } from 'drizzle-orm';
import type { PartyProjectionReader } from '../../application/shared/ports/party-projection-reader.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PartyProjection } from '../../domain/shared/entities/party-projection.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { persistedPartyLifecycle } from './persisted-party-lifecycle.js';

export class DrizzlePartyProjectionReader implements PartyProjectionReader {
  constructor(
    private readonly database: Database,
    private readonly settings: PartySettingsPolicy,
    private readonly authored: DrizzlePlayableContentReader,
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
      // Take a fresh READ COMMITTED snapshot after acquiring the party lock:
      // a waited-for transition may have just inserted its current round.
      const [record] = await transaction
        .select({
          game: { title: games.title, type: games.type },
          host: { name: users.username, id: users.id, avatarMediaId: users.avatarMediaId },
          round: getTableColumns(roundExecutions),
        })
        .from(games)
        .leftJoin(users, eq(users.id, party.hostId))
        .leftJoin(
          roundExecutions,
          party.currentRoundExecutionId
            ? and(eq(roundExecutions.id, party.currentRoundExecutionId), eq(roundExecutions.partyId, party.id))
            : sql`false`,
        )
        .where(eq(games.id, party.gameId));
      if (!record?.host) throw new OperationalError('PARTY_RECONSTRUCTION_INVALID');
      const { game, host, round } = record;
      const content = party.playedContent as PlayedPartyContent | null;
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
      const stageCount = content?.stages.length ?? (await this.authored.count(transaction, party.gameId));
      const databaseTimeMs = await lockPartyAuthority(transaction, authority);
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
        settings: this.settings.normalize(party.settings),
        themeDocument: party.themeDocument,
        content,
        stageCount,
        runtime: persistedPartyLifecycle(party, round, content),
        databaseTimeMs,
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
