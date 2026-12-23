import { Injectable } from '@nestjs/common';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  games,
  mediaAssets,
  predictionOptions,
  predictionPrompts,
  predictions,
  questionAnswers,
  questions,
  quizzes,
} from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { GameType, type QuizQuestionKind } from '@pleey/domain/game';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import type { PlayableContentStage } from '../domain/management/value-objects/playable-content-stage.js';
import { QuizPlayableContentPolicy } from '../domain/types/quiz/services/quiz-playable-content-policy.js';
/** Authoring locks are held by the caller until the party snapshot commits. */
@Injectable()
export class DrizzlePlayableContentReader {
  constructor(private readonly policy: QuizPlayableContentPolicy) {}

  async count(database: Database | DatabaseTransaction, gameId: string): Promise<number> {
    const [game] = await database
      .select({ type: games.type })
      .from(games)
      .where(and(eq(games.id, gameId), isNull(games.deletedAt)));
    if (!game) return 0;
    if (game.type !== GameType.Quiz && game.type !== GameType.Prediction)
      throw new OperationalError('UNSUPPORTED_PLAYED_GAME_TYPE');
    const [result] =
      game.type === GameType.Quiz
        ? await database
            .select({ count: count() })
            .from(questions)
            .innerJoin(quizzes, eq(quizzes.id, questions.quizId))
            .where(and(eq(quizzes.gameId, gameId), isNull(quizzes.deletedAt), isNull(questions.deletedAt)))
        : await database
            .select({ count: count() })
            .from(predictionPrompts)
            .innerJoin(predictions, eq(predictions.id, predictionPrompts.predictionId))
            .where(
              and(eq(predictions.gameId, gameId), isNull(predictions.deletedAt), isNull(predictionPrompts.deletedAt)),
            );
    return result.count;
  }

  async read(transaction: DatabaseTransaction, gameId: string) {
    const [game] = await transaction.select({ type: games.type }).from(games).where(eq(games.id, gameId));
    if (!game || (game.type !== GameType.Quiz && game.type !== GameType.Prediction))
      throw new OperationalError('UNSUPPORTED_PLAYED_GAME_TYPE');
    const stages =
      game.type === GameType.Quiz ? await this.quiz(transaction, gameId) : await this.prediction(transaction, gameId);
    return { gameType: game.type, stages };
  }
  private async quiz(transaction: DatabaseTransaction, gameId: string): Promise<PlayableContentStage[]> {
    const records = await transaction
      .select({
        question: questions,
        media: { id: mediaAssets.id, mimeType: mediaAssets.mimeType, uri: mediaAssets.uri },
      })
      .from(questions)
      .innerJoin(quizzes, eq(quizzes.id, questions.quizId))
      .leftJoin(mediaAssets, eq(mediaAssets.id, questions.mediaAssetId))
      .where(and(eq(quizzes.gameId, gameId), isNull(quizzes.deletedAt), isNull(questions.deletedAt)))
      .orderBy(questions.position, questions.id)
      .for('share', { of: questions });
    if (!records.length) return [];
    const options = await transaction
      .select()
      .from(questionAnswers)
      .where(
        and(
          inArray(
            questionAnswers.questionId,
            records.map(({ question }) => question.id),
          ),
          isNull(questionAnswers.deletedAt),
        ),
      )
      .orderBy(questionAnswers.position, questionAnswers.id);
    return records.map(({ question, media }) => {
      return this.policy.quizStage(
        {
          id: question.id,
          text: question.questionText,
          timeLimitSeconds: question.timeLimit,
          points: question.points,
          stagePosition: question.position,
          media,
          actions: options
            .filter((option) => option.questionId === question.id)
            .map((option) => ({
              id: option.id,
              text: option.text ?? '',
              isCorrect: option.isCorrect,
              position: option.position,
            })),
        },
        question.type as QuizQuestionKind,
      );
    });
  }

  private async prediction(transaction: DatabaseTransaction, gameId: string): Promise<PlayableContentStage[]> {
    const records = await transaction
      .select({ prompt: predictionPrompts })
      .from(predictionPrompts)
      .innerJoin(predictions, eq(predictions.id, predictionPrompts.predictionId))
      .where(and(eq(predictions.gameId, gameId), isNull(predictions.deletedAt), isNull(predictionPrompts.deletedAt)))
      .orderBy(predictionPrompts.position, predictionPrompts.id);
    if (!records.length) return [];
    const options = await transaction
      .select()
      .from(predictionOptions)
      .where(
        and(
          inArray(
            predictionOptions.promptId,
            records.map(({ prompt }) => prompt.id),
          ),
          isNull(predictionOptions.deletedAt),
        ),
      )
      .orderBy(predictionOptions.position, predictionOptions.id);
    return records.map(({ prompt }) => ({
      id: prompt.id,
      text: prompt.promptText,
      timeLimitSeconds: prompt.timeLimit,
      points: prompt.points,
      stagePosition: prompt.position,
      actions: options
        .filter((option) => option.promptId === prompt.id)
        .map((option) => ({
          id: option.id,
          text: option.text ?? '',
          isCorrect: option.isCorrect,
        })),
    }));
  }
}
