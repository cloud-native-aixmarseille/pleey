import { randomInt } from 'node:crypto';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  games,
  media,
  mediaAssets,
  parties,
  partyMediaAssets,
  predictionOptions,
  predictionPrompts,
  predictions,
  questionAnswers,
  questions,
  quizzes,
} from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { GameType, QuizQuestionKind } from '@pleey/domain/game';
import type { PartyActionId, PartySettings, PartyStageId } from '@pleey/domain/party';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { PartyCommandNotAvailableError, PartyStagesNotAvailableError } from '../../domain/errors/index.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';
import type { PartyStageCatalogEntry } from '../../domain/types/shared/entities/party-stage-catalog-entry.js';
import type { AuthoredGameLock } from './authored-game-lock.js';

/** Executed in the first-start transaction. Authoring locks precede party ownership/party locks. */
export class DrizzlePlayedContent {
  constructor(private readonly lockAuthoredGame: AuthoredGameLock) {}
  async lockForStart(transaction: DatabaseTransaction, partyId: string, hostId: string): Promise<void> {
    const [party] = await transaction
      .select({ gameId: parties.gameId })
      .from(parties)
      .where(and(eq(parties.id, partyId), eq(parties.hostId, hostId), isNull(parties.deletedAt)));
    if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-played-content' });
    await this.lockAuthoredGame(transaction, party.gameId);
  }

  async capture(
    transaction: DatabaseTransaction,
    partyId: string,
    settings: PartySettings,
  ): Promise<PlayedPartyContent> {
    const [party] = await transaction
      .select({ gameId: parties.gameId, played: parties.playedContent })
      .from(parties)
      .where(eq(parties.id, partyId));
    if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-played-content' });
    if (party.played !== null) {
      const existing = party.played as PlayedPartyContent;
      if (existing.version !== 1) throw new OperationalError('UNSUPPORTED_PLAYED_CONTENT');
      return existing;
    }
    const [game] = await transaction.select({ type: games.type }).from(games).where(eq(games.id, party.gameId));
    if (!game || (game.type !== GameType.Quiz && game.type !== GameType.Prediction))
      throw new OperationalError('UNSUPPORTED_PLAYED_GAME_TYPE');
    let stages =
      game.type === GameType.Quiz
        ? await this.quiz(transaction, party.gameId)
        : await this.prediction(transaction, party.gameId);
    if (!stages.length) throw new PartyStagesNotAvailableError({ operation: 'drizzle-played-content' });
    if (settings.randomizeStageOrder) stages = this.shuffle(stages);
    stages = stages.map((stage, stagePosition) => ({
      ...stage,
      stagePosition,
      actions:
        settings.randomizeOptionOrder && !stage.preserveActionOrder ? this.shuffle(stage.actions) : stage.actions,
    }));
    const assetIds = [...new Set(stages.map((stage) => stage.media?.id).filter((id): id is string => Boolean(id)))];
    if (assetIds.length) {
      const assets = await transaction
        .select({ id: mediaAssets.id, status: mediaAssets.status })
        .from(mediaAssets)
        .where(inArray(mediaAssets.id, assetIds))
        .orderBy(mediaAssets.id)
        .for('share');
      if (assets.length !== assetIds.length || assets.some((asset) => asset.status !== 'ready'))
        throw new OperationalError('PLAYED_MEDIA_NOT_READY');
      await transaction.insert(partyMediaAssets).values(assetIds.map((mediaAssetId) => ({ partyId, mediaAssetId })));
    }
    const content: PlayedPartyContent = { version: 1, gameType: game.type, stages };
    await transaction.update(parties).set({ playedContent: content }).where(eq(parties.id, partyId));
    return content;
  }

  private async quiz(transaction: DatabaseTransaction, gameId: string): Promise<PartyStageCatalogEntry[]> {
    const records = await transaction
      .select({
        question: questions,
        media: { id: mediaAssets.id, mimeType: mediaAssets.mimeType, uri: mediaAssets.uri },
        legacy: { id: media.id, mimeType: media.mimeType },
      })
      .from(questions)
      .innerJoin(quizzes, eq(quizzes.id, questions.quizId))
      .leftJoin(mediaAssets, eq(mediaAssets.id, questions.mediaAssetId))
      .leftJoin(media, eq(media.id, questions.legacyQuestionMediaId))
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
    return records.map(({ question, media, legacy }) => {
      const trueFalse = question.type === QuizQuestionKind.TrueFalse;
      return {
        id: question.id as PartyStageId,
        text: question.questionText,
        timeLimitSeconds: question.timeLimit,
        points: question.points,
        stagePosition: question.position,
        preserveActionOrder: trueFalse,
        // Disabled media must not prevent play. Preserve the old reference without publishing its bytes or URI.
        media: media ?? (legacy ? { legacyId: legacy.id, mimeType: legacy.mimeType, uri: '' } : null),
        actions: options
          .filter((option) => option.questionId === question.id)
          .map((option) => ({
            id: option.id as PartyActionId,
            text: option.text ?? '',
            isCorrect: option.isCorrect,
            ...(trueFalse ? { booleanValue: option.position === 0 } : {}),
          })),
      };
    });
  }

  private async prediction(transaction: DatabaseTransaction, gameId: string): Promise<PartyStageCatalogEntry[]> {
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
      id: prompt.id as PartyStageId,
      text: prompt.promptText,
      timeLimitSeconds: prompt.timeLimit,
      points: prompt.points,
      stagePosition: prompt.position,
      actions: options
        .filter((option) => option.promptId === prompt.id)
        .map((option) => ({
          id: option.id as PartyActionId,
          text: option.text ?? '',
          isCorrect: option.isCorrect,
        })),
    }));
  }

  private shuffle<T>(values: readonly T[]): T[] {
    const result = [...values];
    for (let index = result.length - 1; index > 0; index--) {
      const target = randomInt(index + 1);
      [result[index], result[target]] = [result[target], result[index]];
    }
    return result;
  }
}
