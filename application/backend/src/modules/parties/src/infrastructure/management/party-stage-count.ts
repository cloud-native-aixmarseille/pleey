import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { games, predictionPrompts, predictions, questions, quizzes } from '@pleey/backend-database/schema';
import { and, count, eq, isNull } from 'drizzle-orm';

export async function partyStageCount(database: Database | DatabaseTransaction, gameId: string): Promise<number> {
  const [game] = await database
    .select({ type: games.type })
    .from(games)
    .where(and(eq(games.id, gameId), isNull(games.deletedAt)));
  if (!game) return 0;
  const [result] =
    game.type === 'quiz'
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
