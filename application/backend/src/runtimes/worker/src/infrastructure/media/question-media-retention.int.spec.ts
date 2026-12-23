import {
  DatabaseMediaAssetStatus,
  DatabasePartyStatus,
  mediaAssets,
  parties,
  partyMediaAssets,
  questions,
} from '@pleey/backend-database/schema';
import { GamePersistenceFixture } from '@pleey/backend-games/testing';
import { DrizzlePartyMediaReferences } from '@pleey/backend-parties/persistence';
import { DrizzleThemeMediaReferences } from '@pleey/backend-themes/persistence';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider question publication with party retention', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'clears pending replacement and retires only media without played references',
    async ({ onTestFinished }) => {
      // Arrange
      const fixture = await GamePersistenceFixture.open(url, [
        new DrizzlePartyMediaReferences(),
        new DrizzleThemeMediaReferences(),
      ]);
      onTestFinished(() => fixture.close());
      const quiz = await fixture.quizzes.create(fixture.hostId, {
        projectId: fixture.projectId,
        title: 'Media',
        description: null,
      });
      const played = await fixture.asset('played');
      const unplayed = await fixture.asset('unplayed');
      const first = await fixture.questions.create(fixture.hostId, quiz.id, fixture.question());
      const second = await fixture.questions.create(fixture.hostId, quiz.id, fixture.question());
      await fixture.database
        .update(questions)
        .set({ mediaAssetId: played.id, mediaProcessingSubmissionId: played.id })
        .where(eq(questions.id, first.id));
      await fixture.database.update(questions).set({ mediaAssetId: unplayed.id }).where(eq(questions.id, second.id));
      const [party] = await fixture.database
        .insert(parties)
        .values({
          gameId: quiz.gameId,
          hostId: fixture.hostId,
          pin: '123456',
          status: DatabasePartyStatus.ENDED,
          settings: {},
          themeDocument: {},
        })
        .returning();
      await fixture.database.insert(partyMediaAssets).values({ partyId: party.id, mediaAssetId: played.id });

      // Act
      await fixture.questions.update(fixture.hostId, first.id, fixture.question({ clearMedia: true }));
      await fixture.questions.update(fixture.hostId, second.id, fixture.question({ clearMedia: true }));

      // Assert
      expect(
        await fixture.database
          .select({ asset: questions.mediaAssetId, pending: questions.mediaProcessingSubmissionId })
          .from(questions),
      ).toEqual([
        { asset: null, pending: null },
        { asset: null, pending: null },
      ]);
      expect(
        await fixture.database
          .select({ status: mediaAssets.status })
          .from(mediaAssets)
          .where(eq(mediaAssets.id, played.id)),
      ).toEqual([{ status: DatabaseMediaAssetStatus.READY }]);
      expect(
        await fixture.database
          .select({ status: mediaAssets.status })
          .from(mediaAssets)
          .where(eq(mediaAssets.id, unplayed.id)),
      ).toEqual([{ status: DatabaseMediaAssetStatus.RETIRED }]);
    },
    30_000,
  );
});
