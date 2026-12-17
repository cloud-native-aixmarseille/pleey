import { Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import { games, parties, questionAnswers, questions, quizzes } from '@pleey/backend-database/schema';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import { DrizzleWorkspacePublicationAccess } from '@pleey/backend-workspaces/persistence';
import { GameType, type GameTypeId } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { and, count, eq, isNull } from 'drizzle-orm';
import { GameIdentifier } from '../../../application/shared/services/identifiers/game-identifier.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import { Quiz, type QuizId } from '../../../domain/types/quiz/entities/quiz.js';
import { QuizNotFoundError } from '../../../domain/types/quiz/errors/index.js';
import type {
  CreateQuizData,
  CreateQuizWithQuestionsData,
  QuizManagementRepository,
  UpdateQuizData,
} from '../../../domain/types/quiz/ports/quiz-management.repository.js';
import { lockGameForEditing } from '../shared/game-authoring-locks.js';

@Injectable()
export class DrizzleQuizManagementRepository implements QuizManagementRepository {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly access: DrizzleWorkspacePublicationAccess,
    private readonly gameIdentifier: GameIdentifier,
    private readonly gameTypeIdentifier: GameTypeIdentifier,
    private readonly projectIdentifier: ProjectIdentifier,
  ) {}

  create(userId: UserId, data: CreateQuizData): Promise<Quiz> {
    return this.createWithQuestions(userId, { ...data, questions: [] });
  }

  async createWithQuestions(userId: UserId, data: CreateQuizWithQuestionsData): Promise<Quiz> {
    return this.database.transaction(async (transaction) => {
      await this.access.requireProjectAccess(transaction, data.projectId, userId);
      return this.insertInAuthorizedProject(transaction, data);
    });
  }

  async insertInAuthorizedProject(transaction: DatabaseTransaction, data: CreateQuizWithQuestionsData): Promise<Quiz> {
    const [game] = await transaction
      .insert(games)
      .values({ type: GameType.Quiz, title: data.title, description: data.description, projectId: data.projectId })
      .returning();
    const [definition] = await transaction.insert(quizzes).values({ gameId: game.id }).returning();
    // Batch inserts keep publication short and stay below PostgreSQL's parameter limit.
    for (let offset = 0; offset < data.questions.length; offset += 500) {
      const stages = data.questions.slice(offset, offset + 500);
      const records = await transaction
        .insert(questions)
        .values(
          stages.map((stage, index) => ({
            quizId: definition.id,
            position: offset + index,
            questionText: stage.questionText,
            type: stage.type,
            timeLimit: stage.timeLimit,
            points: stage.points,
          })),
        )
        .returning({ id: questions.id, position: questions.position });
      const choices = records.flatMap((record) =>
        data.questions[record.position].answers.map((option) => ({
          questionId: record.id,
          text: option.text,
          position: option.position,
          isCorrect: option.isCorrect,
        })),
      );
      for (let choiceOffset = 0; choiceOffset < choices.length; choiceOffset += 1000) {
        await transaction.insert(questionAnswers).values(choices.slice(choiceOffset, choiceOffset + 1000));
      }
    }
    return this.toDomain(definition.id, game, data.questions.length);
  }

  async findById(id: GameTypeId): Promise<Quiz | null> {
    const [record] = await this.database
      .select({ id: quizzes.id, game: games })
      .from(quizzes)
      .innerJoin(games, eq(quizzes.gameId, games.id))
      .where(and(eq(quizzes.id, id), isNull(quizzes.deletedAt), isNull(games.deletedAt)))
      .limit(1);
    if (!record) return null;
    const [stages] = await this.database
      .select({ count: count() })
      .from(questions)
      .where(and(eq(questions.quizId, id), isNull(questions.deletedAt)));
    return this.toDomain(id, record.game, stages.count);
  }

  async update(userId: UserId, id: QuizId, data: UpdateQuizData): Promise<Quiz> {
    return this.database.transaction(async (transaction) => {
      const definition = await this.lockDefinition(transaction, userId, id);
      const [game] = await transaction
        .update(games)
        .set({ title: data.title, description: data.description })
        .where(eq(games.id, definition.gameId))
        .returning();
      const [stages] = await transaction
        .select({ count: count() })
        .from(questions)
        .where(and(eq(questions.quizId, id), isNull(questions.deletedAt)));
      return this.toDomain(id, game, stages.count);
    });
  }

  async delete(userId: UserId, id: QuizId): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const definition = await this.lockDefinition(transaction, userId, id);
      const [party] = await transaction
        .select({ id: parties.id })
        .from(parties)
        .where(eq(parties.gameId, definition.gameId))
        .limit(1);
      Quiz.assertDeletable(definition.gameId, Boolean(party));
      const deletedAt = new Date();
      await transaction.update(quizzes).set({ deletedAt }).where(eq(quizzes.id, id));
      await transaction.update(games).set({ deletedAt }).where(eq(games.id, definition.gameId));
    });
  }

  private async lockDefinition(transaction: DatabaseTransaction, userId: UserId, id: string) {
    const [definition] = await transaction
      .select()
      .from(quizzes)
      .where(and(eq(quizzes.id, id), isNull(quizzes.deletedAt)));
    if (!definition) throw new QuizNotFoundError({ quizId: id });
    await lockGameForEditing(transaction, definition.gameId, userId, this.access);
    return definition;
  }

  private toDomain(id: string, game: typeof games.$inferSelect, stageCount: number): Quiz {
    return new Quiz(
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
