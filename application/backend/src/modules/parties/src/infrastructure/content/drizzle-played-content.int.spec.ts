import { randomInt } from 'node:crypto';
import { games, predictionOptions, predictionPrompts, predictions } from '@pleey/backend-database/schema';
import { QuizPlayableContentPolicy } from '@pleey/backend-games/domain';
import { lockGameForAuthoring } from '@pleey/backend-games/infrastructure';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { DEFAULT_PARTY_SETTINGS } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { PlayedContentPolicy } from '../../domain/shared/services/played-content-policy.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { DrizzlePlayedContent } from './drizzle-played-content.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe('DrizzlePlayedContent', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('captures ordered prediction prompts and options once, excluding deleted authoring records', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      // Act + Assert
      try {
        await fixture.open(serverUrl);
        const { party, host } = await fixture.party();
        await fixture.database.update(games).set({ type: 'prediction' }).where(eq(games.id, party.gameId));
        const [prediction] = await fixture.database.insert(predictions).values({ gameId: party.gameId }).returning();
        const prompts = await fixture.database
          .insert(predictionPrompts)
          .values([
            { predictionId: prediction.id, promptText: 'Second', position: 1 },
            { predictionId: prediction.id, promptText: 'First', position: 0, timeLimit: 60, points: 750 },
            { predictionId: prediction.id, promptText: 'Deleted', position: 2, deletedAt: new Date() },
          ])
          .returning();
        const options = await fixture.database
          .insert(predictionOptions)
          .values([
            { promptId: prompts[1].id, text: 'Incorrect', position: 1, isCorrect: false },
            { promptId: prompts[1].id, text: 'Correct', position: 0, isCorrect: true },
            { promptId: prompts[1].id, text: 'Deleted option', position: 2, isCorrect: false, deletedAt: new Date() },
            { promptId: prompts[0].id, text: 'Second choice', position: 0, isCorrect: true },
          ])
          .returning();
        const content = new DrizzlePlayedContent(
          lockGameForAuthoring,
          new PlayedContentPolicy(randomInt),
          new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
        );
        // Act
        const played = await fixture.database.transaction(async (transaction) => {
          await content.lockForStart(transaction, party.id, host.user.id);
          return content.capture(transaction, party.id, DEFAULT_PARTY_SETTINGS);
        });
        // Assert
        expect(played.gameType).toBe('prediction');
        expect(played.stages.map((stage) => stage.text)).toEqual(['First', 'Second']);
        expect(played.stages[0]).toMatchObject({ timeLimitSeconds: 60, points: 750, stagePosition: 0 });
        expect(played.stages[0].actions).toEqual([
          { id: options[1].id, text: 'Correct', isCorrect: true },
          { id: options[0].id, text: 'Incorrect', isCorrect: false },
        ]);
        // Act: later source edits and deletion must not change already captured play.
        await fixture.database
          .update(predictionOptions)
          .set({ isCorrect: false })
          .where(eq(predictionOptions.id, options[1].id));
        await fixture.database
          .update(predictionPrompts)
          .set({ promptText: 'Changed', deletedAt: new Date() })
          .where(eq(predictionPrompts.predictionId, prediction.id));
        const repeated = await fixture.database.transaction((transaction) =>
          content.capture(transaction, party.id, DEFAULT_PARTY_SETTINGS),
        );
        // Assert
        expect(repeated).toEqual(played);
      } finally {
        await fixture.close();
      }
    });
  });
});
