import { Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import { games, predictionOptions, predictionPrompts, predictions } from '@pleey/backend-database/schema';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { DrizzleWorkspacePublicationAccess } from '@pleey/backend-workspaces/persistence';
import type { UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import { and, asc, count, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { PredictionPromptIdentifier } from '../../../application/types/prediction/services/prediction-prompt-identifier.js';
import { PredictionSelectableOptionIdentifier } from '../../../application/types/prediction/services/prediction-selectable-option-identifier.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import type { PredictionId } from '../../../domain/types/prediction/entities/prediction.js';
import {
  PredictionPrompt,
  type PredictionPromptId,
} from '../../../domain/types/prediction/entities/prediction-prompt.js';
import { PredictionPromptNotFoundError } from '../../../domain/types/prediction/errors/index.js';
import type {
  PredictionPromptMutationData,
  PredictionPromptRepository,
} from '../../../domain/types/prediction/ports/prediction-prompt.repository.js';
import { persistStageOrder } from '../shared/authoring-stage-order.js';
import { lockGameForEditing } from '../shared/game-authoring-locks.js';
import { SelectableOptionMapper } from '../shared/selectable-option-mapper.js';

type StageRecord = typeof predictionPrompts.$inferSelect & {
  options: (typeof predictionOptions.$inferSelect)[];
};

@Injectable()
export class DrizzlePredictionPromptRepository implements PredictionPromptRepository {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly access: DrizzleWorkspacePublicationAccess,
    private readonly gameTypeIdentifier: GameTypeIdentifier,
    private readonly stageIdentifier: PredictionPromptIdentifier,
    private readonly optionIdentifier: PredictionSelectableOptionIdentifier,
    private readonly optionMapper: SelectableOptionMapper,
    private readonly pagination: PaginationQueryNormalizer,
  ) {}

  async create(userId: UserId, parentId: PredictionId, data: PredictionPromptMutationData): Promise<PredictionPrompt> {
    return this.database.transaction(async (transaction) => {
      await this.lockParent(transaction, userId, parentId);
      const current = await this.orderedStages(transaction, parentId);
      const target = Math.max(0, Math.min(data.position ?? current.length, current.length));
      const [stage] = await transaction
        .insert(predictionPrompts)
        .values({
          predictionId: parentId,
          position: Math.min(0, ...current.map((item) => item.position)) - 1,
          promptText: data.promptText,
          timeLimit: data.timeLimit,
          points: data.points,
        })
        .returning();
      await this.replaceOptions(transaction, stage.id, data);
      const order = current.map((item) => item.id);
      order.splice(target, 0, stage.id);
      await persistStageOrder(transaction, predictionPrompts, order);
      const [record] = await this.readStages(transaction, eq(predictionPrompts.id, stage.id), 1);
      if (!record) throw new PredictionPromptNotFoundError({ operation: 'drizzle-prediction-prompt.repository' });
      return this.toDomain(record);
    });
  }

  async findById(id: PredictionPromptId): Promise<PredictionPrompt | null> {
    const [stage] = await this.readStages(this.database, eq(predictionPrompts.id, id), 1);
    return stage ? this.toDomain(stage) : null;
  }

  async findByPredictionId(parentId: PredictionId, query: PaginationQuery): Promise<PaginatedResult<PredictionPrompt>> {
    const page = this.pagination.normalizeQuery(query);
    return this.database.transaction(
      async (transaction) => {
        const condition = eq(predictionPrompts.predictionId, parentId);
        const [total] = await transaction
          .select({ count: count() })
          .from(predictionPrompts)
          .innerJoin(predictions, eq(predictionPrompts.predictionId, predictions.id))
          .innerJoin(games, eq(predictions.gameId, games.id))
          .where(
            and(condition, isNull(predictionPrompts.deletedAt), isNull(predictions.deletedAt), isNull(games.deletedAt)),
          );
        const records = await this.readStages(transaction, condition, page.pageSize, page.skip);
        return this.pagination.toPaginatedResult(
          page,
          records.map((stage) => this.toDomain(stage)),
          total.count,
        );
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  async update(userId: UserId, id: PredictionPromptId, data: PredictionPromptMutationData): Promise<PredictionPrompt> {
    return this.database.transaction(async (transaction) => {
      const [source] = await transaction
        .select()
        .from(predictionPrompts)
        .where(and(eq(predictionPrompts.id, id), isNull(predictionPrompts.deletedAt)));
      if (!source) throw new PredictionPromptNotFoundError({ operation: 'drizzle-prediction-prompt.repository' });
      await this.lockParent(transaction, userId, source.predictionId);
      const [current] = await transaction
        .select()
        .from(predictionPrompts)
        .where(and(eq(predictionPrompts.id, id), isNull(predictionPrompts.deletedAt)));
      if (!current) throw new PredictionPromptNotFoundError({ operation: 'drizzle-prediction-prompt.repository' });
      const ordered = await this.orderedStages(transaction, source.predictionId);
      const order = ordered.map((item) => item.id);
      const previousPosition = order.indexOf(id);
      order.splice(previousPosition, 1);
      order.splice(Math.max(0, Math.min(data.position ?? previousPosition, order.length)), 0, id);
      await transaction
        .update(predictionPrompts)
        .set({ promptText: data.promptText, timeLimit: data.timeLimit, points: data.points })
        .where(eq(predictionPrompts.id, id));
      await this.replaceOptions(transaction, id, data);
      await persistStageOrder(transaction, predictionPrompts, order);
      const [record] = await this.readStages(transaction, eq(predictionPrompts.id, id), 1);
      if (!record) throw new PredictionPromptNotFoundError({ operation: 'drizzle-prediction-prompt.repository' });
      return this.toDomain(record);
    });
  }

  async delete(userId: UserId, id: PredictionPromptId): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const [source] = await transaction.select().from(predictionPrompts).where(eq(predictionPrompts.id, id));
      if (!source) throw new PredictionPromptNotFoundError({ operation: 'drizzle-prediction-prompt.repository' });
      await this.lockParent(transaction, userId, source.predictionId);
      await transaction.delete(predictionPrompts).where(eq(predictionPrompts.id, id)).returning();
      await persistStageOrder(
        transaction,
        predictionPrompts,
        (await this.orderedStages(transaction, source.predictionId)).map((stage) => stage.id),
      );
    });
  }

  private async lockParent(transaction: DatabaseTransaction, userId: UserId, id: string): Promise<void> {
    const [parent] = await transaction
      .select({ gameId: predictions.gameId })
      .from(predictions)
      .where(and(eq(predictions.id, id), isNull(predictions.deletedAt)));
    if (!parent) throw new PredictionPromptNotFoundError({ operation: 'drizzle-prediction-prompt.repository' });
    await lockGameForEditing(transaction, parent.gameId, userId, this.access);
  }

  private orderedStages(transaction: DatabaseTransaction, parentId: string) {
    return transaction
      .select({ id: predictionPrompts.id, position: predictionPrompts.position })
      .from(predictionPrompts)
      .where(and(eq(predictionPrompts.predictionId, parentId), isNull(predictionPrompts.deletedAt)))
      .orderBy(asc(predictionPrompts.position), asc(predictionPrompts.id));
  }

  private async replaceOptions(
    transaction: DatabaseTransaction,
    stageId: string,
    data: PredictionPromptMutationData,
  ): Promise<void> {
    await transaction.delete(predictionOptions).where(eq(predictionOptions.promptId, stageId));
    if (data.options.length)
      await transaction.insert(predictionOptions).values(
        data.options.map((option) => ({
          promptId: stageId,
          text: option.text,
          position: option.position,
          isCorrect: option.isCorrect,
        })),
      );
  }

  private async readStages(database: Database, condition: SQL, limit: number, offset = 0): Promise<StageRecord[]> {
    const records = await database
      .select({ stage: predictionPrompts })
      .from(predictionPrompts)
      .innerJoin(predictions, eq(predictionPrompts.predictionId, predictions.id))
      .innerJoin(games, eq(predictions.gameId, games.id))
      .where(
        and(condition, isNull(predictionPrompts.deletedAt), isNull(predictions.deletedAt), isNull(games.deletedAt)),
      )
      .orderBy(asc(predictionPrompts.position), asc(predictionPrompts.id))
      .limit(limit)
      .offset(offset);
    if (!records.length) return [];
    const options = await database
      .select()
      .from(predictionOptions)
      .where(
        and(
          inArray(
            predictionOptions.promptId,
            records.map(({ stage }) => stage.id),
          ),
          isNull(predictionOptions.deletedAt),
        ),
      )
      .orderBy(asc(predictionOptions.position), asc(predictionOptions.id));
    return records.map((record) => ({
      ...record.stage,
      options: options.filter((option) => option.promptId === record.stage.id),
    }));
  }

  private toDomain(stage: StageRecord): PredictionPrompt {
    return new PredictionPrompt(
      this.stageIdentifier.parse(stage.id),
      this.gameTypeIdentifier.parse(stage.predictionId),
      stage.position,
      stage.promptText,
      stage.timeLimit,
      stage.points,
      stage.options.map((option) =>
        this.optionMapper.toDomain(this.optionMapper.toRecord(option, this.optionIdentifier)),
      ),
    );
  }
}
