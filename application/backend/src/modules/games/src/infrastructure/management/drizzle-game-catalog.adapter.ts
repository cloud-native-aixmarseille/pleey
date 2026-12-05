import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  games,
  organizations,
  predictionPrompts,
  predictions,
  projects,
  questions,
  quizzes,
} from '@pleey/backend-database/schema';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { and, asc, count, desc, eq, ilike, inArray, isNull, or } from 'drizzle-orm';
import type {
  GameCatalogPort,
  ListProjectGamesQuery,
  ProjectGameCatalogPage,
} from '../../application/management/ports/game-catalog.port.js';
import { GameIdentifier } from '../../application/shared/services/identifiers/game-identifier.js';
import { GameTypeIdentifier } from '../../application/types/shared/services/game-type-identifier.js';

@Injectable()
export class DrizzleGameCatalogAdapter implements GameCatalogPort {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly gameIdentifier: GameIdentifier,
    private readonly gameTypeIdentifier: GameTypeIdentifier,
    private readonly pagination: PaginationQueryNormalizer,
  ) {}

  async listProjectGames(query: ListProjectGamesQuery): Promise<ProjectGameCatalogPage> {
    const page = this.pagination.normalizeQuery(query);
    const scope = and(
      eq(games.projectId, query.projectId),
      isNull(games.deletedAt),
      isNull(projects.deletedAt),
      isNull(organizations.deletedAt),
    );
    const search = page.search ? `%${page.search.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const filtered = and(
      scope,
      query.types?.length ? inArray(games.type, [...query.types]) : undefined,
      search ? or(ilike(games.title, search), ilike(games.description, search)) : undefined,
    );
    const order =
      query.sortField === 'title'
        ? [(query.sortDirection === 'desc' ? desc : asc)(games.title), desc(games.createdAt), asc(games.id)]
        : [(query.sortDirection === 'asc' ? asc : desc)(games.createdAt), asc(games.title), asc(games.id)];
    return this.database.transaction(
      async (transaction) => {
        const [overall] = await transaction
          .select({ count: count() })
          .from(games)
          .innerJoin(projects, eq(games.projectId, projects.id))
          .innerJoin(organizations, eq(projects.organizationId, organizations.id))
          .where(scope);
        const [total] = await transaction
          .select({ count: count() })
          .from(games)
          .innerJoin(projects, eq(games.projectId, projects.id))
          .innerJoin(organizations, eq(projects.organizationId, organizations.id))
          .where(filtered);
        const records = await transaction
          .select({
            game: games,
            quizId: quizzes.id,
            predictionId: predictions.id,
            questionCount: transaction.$count(
              questions,
              and(eq(questions.quizId, quizzes.id), isNull(questions.deletedAt)),
            ),
            promptCount: transaction.$count(
              predictionPrompts,
              and(eq(predictionPrompts.predictionId, predictions.id), isNull(predictionPrompts.deletedAt)),
            ),
          })
          .from(games)
          .innerJoin(projects, eq(games.projectId, projects.id))
          .innerJoin(organizations, eq(projects.organizationId, organizations.id))
          .leftJoin(quizzes, and(eq(quizzes.gameId, games.id), isNull(quizzes.deletedAt)))
          .leftJoin(predictions, and(eq(predictions.gameId, games.id), isNull(predictions.deletedAt)))
          .where(filtered)
          .orderBy(...order)
          .offset(page.skip)
          .limit(page.pageSize);
        return this.pagination.toPaginatedResult(
          page,
          records.map(({ game, quizId, predictionId, questionCount, promptCount }) => ({
            gameId: this.gameIdentifier.parse(game.id),
            type: game.type,
            title: game.title,
            description: game.description,
            createdAt: game.createdAt,
            gameTypeId: quizId || predictionId ? this.gameTypeIdentifier.parse(quizId ?? predictionId ?? '') : null,
            stageCount: quizId ? questionCount : predictionId ? promptCount : 0,
          })),
          total.count,
          overall.count,
        );
      },
      { isolationLevel: 'repeatable read' },
    );
  }
}
