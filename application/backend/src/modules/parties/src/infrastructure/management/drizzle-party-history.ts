import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { games, parties, partyParticipants, roundExecutions, scores } from '@pleey/backend-database/schema';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import type { UserId } from '@pleey/domain/identity';
import type { PaginationQuery } from '@pleey/domain/pagination';
import { PartyHistoryRole, PartyRoundState } from '@pleey/domain/party';
import { and, count, desc, eq, isNull, or, sql } from 'drizzle-orm';
import type {
  UserGameHistoryPage,
  UserGameHistoryPort,
} from '../../application/history/ports/user-game-history.port.js';
import type { ListPartiesQuery } from '../../application/shared/ports/party-management.port.js';
import { PartySummaryMapper } from './party-summary-mapper.js';

@Injectable()
export class DrizzlePartyHistory implements UserGameHistoryPort {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly summaries: PartySummaryMapper,
    private readonly pagination: PaginationQueryNormalizer,
  ) {}

  async list(userId: UserId, query: PaginationQuery): Promise<UserGameHistoryPage> {
    const result = await this.records(userId, query);
    return this.pagination.toPaginatedResult(
      result.page,
      result.records.map(({ party, title, gameType, points }) => ({
        partyId: party.id,
        title,
        gameType,
        status: party.status,
        createdAt: party.createdAt,
        role: party.hostId === userId ? (PartyHistoryRole.HOST as const) : (PartyHistoryRole.PLAYER as const),
        points: points === null ? null : Number(points),
      })),
      result.total,
    );
  }

  async listParties(query: ListPartiesQuery) {
    const result = await this.records(query.userId, query);
    return this.pagination.toPaginatedResult(
      result.page,
      result.records.map(({ party }) => this.summaries.map(party, query.userId)),
      result.total,
    );
  }

  private async records(userId: UserId, query: PaginationQuery) {
    const page = this.pagination.normalizeQuery(query);
    return this.database.transaction(
      async (transaction) => {
        const membership = transaction
          .select({ id: partyParticipants.id })
          .from(partyParticipants)
          .where(and(eq(partyParticipants.partyId, parties.id), eq(partyParticipants.userId, userId)));
        // History belongs to the captured participant/host, independently of authoring membership.
        const scope = and(isNull(parties.deletedAt), or(eq(parties.hostId, userId), sql`exists (${membership})`));
        const [total] = await transaction.select({ count: count() }).from(parties).where(scope);
        const ownPoints = transaction
          .select({ total: sql<number>`sum(${scores.points})::bigint` })
          .from(scores)
          .innerJoin(partyParticipants, eq(partyParticipants.id, scores.participantId))
          .leftJoin(roundExecutions, eq(roundExecutions.id, scores.roundExecutionId))
          .where(
            and(
              eq(scores.partyId, parties.id),
              eq(partyParticipants.userId, userId),
              isNull(scores.deletedAt),
              or(
                isNull(scores.roundExecutionId),
                and(eq(roundExecutions.state, PartyRoundState.CLOSED), eq(roundExecutions.scoringExcluded, false)),
              ),
            ),
          );
        const records = await transaction
          .select({
            party: {
              id: parties.id,
              gameId: parties.gameId,
              pin: parties.pin,
              status: parties.status,
              hostId: parties.hostId,
              createdAt: parties.createdAt,
            },
            title: games.title,
            gameType: games.type,
            points: sql<number | null>`(${ownPoints})`,
          })
          .from(parties)
          .innerJoin(games, eq(games.id, parties.gameId))
          .where(scope)
          .orderBy(desc(parties.createdAt), desc(parties.id))
          .limit(page.pageSize)
          .offset(page.skip);
        return { page, total: total.count, records };
      },
      { isolationLevel: 'repeatable read' },
    );
  }
}
