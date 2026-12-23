import { Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import { games, mediaAssets, questionAnswers, questions, quizzes } from '@pleey/backend-database/schema';
import { DrizzleMediaAssetLifecycle } from '@pleey/backend-media/persistence';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { DrizzleWorkspacePublicationAccess } from '@pleey/backend-workspaces/persistence';
import type { UserId } from '@pleey/domain/identity';
import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import { and, asc, count, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { QuizQuestionIdentifier } from '../../../application/types/quiz/services/quiz-question-identifier.js';
import { QuizSelectableOptionIdentifier } from '../../../application/types/quiz/services/quiz-selectable-option-identifier.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import type { QuizId } from '../../../domain/types/quiz/entities/quiz.js';
import {
  QuizQuestion,
  type QuizQuestionId,
  QuizQuestionType,
} from '../../../domain/types/quiz/entities/quiz-question.js';
import { QuestionNotFoundError } from '../../../domain/types/quiz/errors/index.js';
import type {
  QuizQuestionMutationData,
  QuizQuestionRepository,
} from '../../../domain/types/quiz/ports/quiz-question.repository.js';
import { persistStageOrder } from '../shared/authoring-stage-order.js';
import { lockGameForEditing } from '../shared/game-authoring-locks.js';
import { SelectableOptionMapper } from '../shared/selectable-option-mapper.js';

type StageRecord = typeof questions.$inferSelect & {
  options: (typeof questionAnswers.$inferSelect)[];
  media: { id: string; mimeType: string; uri: string } | null;
};

@Injectable()
export class DrizzleQuizQuestionRepository implements QuizQuestionRepository {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly access: DrizzleWorkspacePublicationAccess,
    private readonly gameTypeIdentifier: GameTypeIdentifier,
    private readonly stageIdentifier: QuizQuestionIdentifier,
    private readonly optionIdentifier: QuizSelectableOptionIdentifier,
    private readonly optionMapper: SelectableOptionMapper,
    private readonly pagination: PaginationQueryNormalizer,
    private readonly mediaLifecycle: DrizzleMediaAssetLifecycle,
  ) {}

  async create(userId: UserId, parentId: QuizId, data: QuizQuestionMutationData): Promise<QuizQuestion> {
    return this.database.transaction(async (transaction) => {
      await this.lockParent(transaction, userId, parentId);
      const current = await this.orderedStages(transaction, parentId);
      const target = Math.max(0, Math.min(data.position ?? current.length, current.length));
      const [stage] = await transaction
        .insert(questions)
        .values({
          quizId: parentId,
          position: Math.min(0, ...current.map((item) => item.position)) - 1,
          questionText: data.questionText,
          type: data.type,
          timeLimit: data.timeLimit,
          points: data.points,
        })
        .returning();
      await this.replaceOptions(transaction, stage.id, data);
      const order = current.map((item) => item.id);
      order.splice(target, 0, stage.id);
      await persistStageOrder(transaction, questions, order);
      const [record] = await this.readStages(transaction, eq(questions.id, stage.id), 1);
      if (!record) throw new QuestionNotFoundError({ operation: 'drizzle-quiz-question.repository' });
      return this.toDomain(record);
    });
  }

  async findById(id: QuizQuestionId): Promise<QuizQuestion | null> {
    const [stage] = await this.readStages(this.database, eq(questions.id, id), 1);
    return stage ? this.toDomain(stage) : null;
  }

  async findByMediaAssetId(assetId: string): Promise<QuizQuestion | null> {
    const [stage] = await this.readStages(this.database, eq(questions.mediaAssetId, assetId), 1);
    return stage ? this.toDomain(stage) : null;
  }

  async findByQuizId(parentId: QuizId, query: PaginationQuery): Promise<PaginatedResult<QuizQuestion>> {
    const page = this.pagination.normalizeQuery(query);
    return this.database.transaction(
      async (transaction) => {
        const condition = eq(questions.quizId, parentId);
        const [total] = await transaction
          .select({ count: count() })
          .from(questions)
          .innerJoin(quizzes, eq(questions.quizId, quizzes.id))
          .innerJoin(games, eq(quizzes.gameId, games.id))
          .where(and(condition, isNull(questions.deletedAt), isNull(quizzes.deletedAt), isNull(games.deletedAt)));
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

  async update(userId: UserId, id: QuizQuestionId, data: QuizQuestionMutationData): Promise<QuizQuestion> {
    return this.database.transaction(async (transaction) => {
      const [source] = await transaction
        .select()
        .from(questions)
        .where(and(eq(questions.id, id), isNull(questions.deletedAt)));
      if (!source) throw new QuestionNotFoundError({ operation: 'drizzle-quiz-question.repository' });
      await this.lockParent(transaction, userId, source.quizId);
      const [current] = await transaction
        .select()
        .from(questions)
        .where(and(eq(questions.id, id), isNull(questions.deletedAt)));
      if (!current) throw new QuestionNotFoundError({ operation: 'drizzle-quiz-question.repository' });
      const ordered = await this.orderedStages(transaction, source.quizId);
      const order = ordered.map((item) => item.id);
      const previousPosition = order.indexOf(id);
      order.splice(previousPosition, 1);
      order.splice(Math.max(0, Math.min(data.position ?? previousPosition, order.length)), 0, id);
      await transaction
        .update(questions)
        .set({
          questionText: data.questionText,
          type: data.type,
          timeLimit: data.timeLimit,
          points: data.points,
          ...(data.clearMedia ? { mediaAssetId: null, mediaProcessingSubmissionId: null } : {}),
        })
        .where(eq(questions.id, id));
      if (data.clearMedia && current.mediaAssetId) await this.mediaLifecycle.retire(transaction, current.mediaAssetId);
      await this.replaceOptions(transaction, id, data);
      await persistStageOrder(transaction, questions, order);
      const [record] = await this.readStages(transaction, eq(questions.id, id), 1);
      if (!record) throw new QuestionNotFoundError({ operation: 'drizzle-quiz-question.repository' });
      return this.toDomain(record);
    });
  }

  async delete(userId: UserId, id: QuizQuestionId): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const [source] = await transaction.select().from(questions).where(eq(questions.id, id));
      if (!source) throw new QuestionNotFoundError({ operation: 'drizzle-quiz-question.repository' });
      await this.lockParent(transaction, userId, source.quizId);
      const [removed] = await transaction.delete(questions).where(eq(questions.id, id)).returning();
      if (removed?.mediaAssetId) await this.mediaLifecycle.retire(transaction, removed.mediaAssetId);
      await persistStageOrder(
        transaction,
        questions,
        (await this.orderedStages(transaction, source.quizId)).map((stage) => stage.id),
      );
    });
  }

  private async lockParent(transaction: DatabaseTransaction, userId: UserId, id: string): Promise<void> {
    const [parent] = await transaction
      .select({ gameId: quizzes.gameId })
      .from(quizzes)
      .where(and(eq(quizzes.id, id), isNull(quizzes.deletedAt)));
    if (!parent) throw new QuestionNotFoundError({ operation: 'drizzle-quiz-question.repository' });
    await lockGameForEditing(transaction, parent.gameId, userId, this.access);
  }

  private orderedStages(transaction: DatabaseTransaction, parentId: string) {
    return transaction
      .select({ id: questions.id, position: questions.position })
      .from(questions)
      .where(and(eq(questions.quizId, parentId), isNull(questions.deletedAt)))
      .orderBy(asc(questions.position), asc(questions.id));
  }

  private async replaceOptions(
    transaction: DatabaseTransaction,
    stageId: string,
    data: QuizQuestionMutationData,
  ): Promise<void> {
    await transaction.delete(questionAnswers).where(eq(questionAnswers.questionId, stageId));
    if (data.answers.length)
      await transaction.insert(questionAnswers).values(
        data.answers.map((option) => ({
          questionId: stageId,
          text: option.text,
          position: option.position,
          isCorrect: option.isCorrect,
        })),
      );
  }

  private async readStages(database: Database, condition: SQL, limit: number, offset = 0): Promise<StageRecord[]> {
    const records = await database
      .select({ stage: questions, media: { id: mediaAssets.id, mimeType: mediaAssets.mimeType, uri: mediaAssets.uri } })
      .from(questions)
      .innerJoin(quizzes, eq(questions.quizId, quizzes.id))
      .innerJoin(games, eq(quizzes.gameId, games.id))
      .leftJoin(mediaAssets, eq(questions.mediaAssetId, mediaAssets.id))
      .where(and(condition, isNull(questions.deletedAt), isNull(quizzes.deletedAt), isNull(games.deletedAt)))
      .orderBy(asc(questions.position), asc(questions.id))
      .limit(limit)
      .offset(offset);
    if (!records.length) return [];
    const options = await database
      .select()
      .from(questionAnswers)
      .where(
        and(
          inArray(
            questionAnswers.questionId,
            records.map(({ stage }) => stage.id),
          ),
          isNull(questionAnswers.deletedAt),
        ),
      )
      .orderBy(asc(questionAnswers.position), asc(questionAnswers.id));
    return records.map((record) => ({
      ...record.stage,
      options: options.filter((option) => option.questionId === record.stage.id),
      media: record.media,
    }));
  }

  private toDomain(stage: StageRecord): QuizQuestion {
    return new QuizQuestion(
      this.stageIdentifier.parse(stage.id),
      this.gameTypeIdentifier.parse(stage.quizId),
      stage.position,
      stage.questionText,
      stage.type as QuizQuestionType,
      stage.timeLimit,
      stage.points,
      stage.options.map((option) =>
        this.optionMapper.toDomain(this.optionMapper.toRecord(option, this.optionIdentifier)),
      ),
      stage.media,
    );
  }
}
