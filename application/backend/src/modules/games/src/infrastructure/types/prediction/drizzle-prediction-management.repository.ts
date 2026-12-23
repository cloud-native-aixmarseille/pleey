import { Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import { games, parties, predictionOptions, predictionPrompts, predictions } from '@pleey/backend-database/schema';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import { DrizzleWorkspacePublicationAccess } from '@pleey/backend-workspaces/persistence';
import { GameType, type GameTypeId } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { and, count, eq, isNull } from 'drizzle-orm';
import { GameIdentifier } from '../../../application/shared/services/identifiers/game-identifier.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import { Prediction, type PredictionId } from '../../../domain/types/prediction/entities/prediction.js';
import { PredictionNotFoundError } from '../../../domain/types/prediction/errors/index.js';
import type {
  CreatePredictionData,
  CreatePredictionWithPromptsData,
  PredictionManagementRepository,
  UpdatePredictionData,
} from '../../../domain/types/prediction/ports/prediction-management.repository.js';
import { lockGameForEditing } from '../shared/game-authoring-locks.js';

@Injectable()
export class DrizzlePredictionManagementRepository implements PredictionManagementRepository {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly access: DrizzleWorkspacePublicationAccess,
    private readonly gameIdentifier: GameIdentifier,
    private readonly gameTypeIdentifier: GameTypeIdentifier,
    private readonly projectIdentifier: ProjectIdentifier,
  ) {}

  create(userId: UserId, data: CreatePredictionData): Promise<Prediction> {
    return this.createWithPrompts(userId, { ...data, prompts: [] });
  }

  async createWithPrompts(userId: UserId, data: CreatePredictionWithPromptsData): Promise<Prediction> {
    return this.database.transaction(async (transaction) => {
      await this.access.requireProjectAccess(transaction, data.projectId, userId);
      return this.insertInAuthorizedProject(transaction, data);
    });
  }

  async insertInAuthorizedProject(
    transaction: DatabaseTransaction,
    data: CreatePredictionWithPromptsData,
  ): Promise<Prediction> {
    const [game] = await transaction
      .insert(games)
      .values({
        type: GameType.Prediction,
        title: data.title,
        description: data.description,
        projectId: data.projectId,
      })
      .returning();
    const [definition] = await transaction.insert(predictions).values({ gameId: game.id }).returning();
    // Batch inserts keep publication short and stay below PostgreSQL's parameter limit.
    for (let offset = 0; offset < data.prompts.length; offset += 500) {
      const stages = data.prompts.slice(offset, offset + 500);
      const records = await transaction
        .insert(predictionPrompts)
        .values(
          stages.map((stage, index) => ({
            predictionId: definition.id,
            position: offset + index,
            promptText: stage.promptText,
            timeLimit: stage.timeLimit,
            points: stage.points,
          })),
        )
        .returning({ id: predictionPrompts.id, position: predictionPrompts.position });
      const choices = records.flatMap((record) =>
        data.prompts[record.position].options.map((option) => ({
          promptId: record.id,
          text: option.text,
          position: option.position,
          isCorrect: option.isCorrect,
        })),
      );
      for (let choiceOffset = 0; choiceOffset < choices.length; choiceOffset += 1000) {
        await transaction.insert(predictionOptions).values(choices.slice(choiceOffset, choiceOffset + 1000));
      }
    }
    return this.toDomain(definition.id, game, data.prompts.length);
  }

  async findById(id: GameTypeId): Promise<Prediction | null> {
    const [record] = await this.database
      .select({ id: predictions.id, game: games })
      .from(predictions)
      .innerJoin(games, eq(predictions.gameId, games.id))
      .where(and(eq(predictions.id, id), isNull(predictions.deletedAt), isNull(games.deletedAt)))
      .limit(1);
    if (!record) return null;
    const [stages] = await this.database
      .select({ count: count() })
      .from(predictionPrompts)
      .where(and(eq(predictionPrompts.predictionId, id), isNull(predictionPrompts.deletedAt)));
    return this.toDomain(id, record.game, stages.count);
  }

  async update(userId: UserId, id: PredictionId, data: UpdatePredictionData): Promise<Prediction> {
    return this.database.transaction(async (transaction) => {
      const definition = await this.lockDefinition(transaction, userId, id);
      const [game] = await transaction
        .update(games)
        .set({ title: data.title, description: data.description })
        .where(eq(games.id, definition.gameId))
        .returning();
      const [stages] = await transaction
        .select({ count: count() })
        .from(predictionPrompts)
        .where(and(eq(predictionPrompts.predictionId, id), isNull(predictionPrompts.deletedAt)));
      return this.toDomain(id, game, stages.count);
    });
  }

  async delete(userId: UserId, id: PredictionId): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const definition = await this.lockDefinition(transaction, userId, id);
      const [party] = await transaction
        .select({ id: parties.id })
        .from(parties)
        .where(eq(parties.gameId, definition.gameId))
        .limit(1);
      Prediction.assertDeletable(definition.gameId, Boolean(party));
      const deletedAt = new Date();
      await transaction.update(predictions).set({ deletedAt }).where(eq(predictions.id, id));
      await transaction.update(games).set({ deletedAt }).where(eq(games.id, definition.gameId));
    });
  }

  private async lockDefinition(transaction: DatabaseTransaction, userId: UserId, id: string) {
    const [definition] = await transaction
      .select()
      .from(predictions)
      .where(and(eq(predictions.id, id), isNull(predictions.deletedAt)));
    if (!definition) throw new PredictionNotFoundError({ predictionId: id });
    await lockGameForEditing(transaction, definition.gameId, userId, this.access);
    return definition;
  }

  private toDomain(id: string, game: typeof games.$inferSelect, stageCount: number): Prediction {
    return new Prediction(
      this.gameTypeIdentifier.parse(id),
      this.gameIdentifier.parse(game.id),
      this.projectIdentifier.parse(game.projectId),
      game.title,
      game.description,
      game.createdAt,
      stageCount,
    );
  }
}
