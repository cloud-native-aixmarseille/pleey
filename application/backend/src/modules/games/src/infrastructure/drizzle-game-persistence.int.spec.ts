import {
  DatabasePartyStatus,
  games,
  mediaAssets,
  parties,
  partyMediaAssets,
  questions,
} from '@pleey/backend-database/schema';
import { PredictionErrorCode, QuizErrorCode } from '@pleey/domain/errors';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { GamePersistenceFixture } from '../test-utils/fixtures/integration/game-persistence.fixture.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider authored games', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'orders imported content, pages without overlap and keeps catalog counts scoped',
    async () => {
      // Arrange
      const fixture = await GamePersistenceFixture.open(url);
      try {
        const quiz = await fixture.quizzes.createWithQuestions({
          projectId: fixture.projectId,
          title: 'Release quiz',
          description: null,
          questions: [
            fixture.question({ questionText: 'First' }),
            fixture.question({ questionText: 'Second' }),
            fixture.question({ questionText: 'Third' }),
          ],
        });
        const prediction = await fixture.predictions.createWithPrompts({
          projectId: fixture.projectId,
          title: 'Prediction',
          description: null,
          prompts: [
            fixture.prompt({ promptText: 'First' }),
            fixture.prompt({ promptText: 'Second' }),
            fixture.prompt({ promptText: 'Third' }),
          ],
        });
        // Act
        const first = await fixture.questions.findByQuizId(quiz.id, { page: 1, pageSize: 2 });
        const second = await fixture.questions.findByQuizId(quiz.id, { page: 2, pageSize: 2 });
        const predictionPage = await fixture.prompts.findByPredictionId(prediction.id, { page: 2, pageSize: 2 });
        const catalog = await fixture.catalog.listProjectGames({
          projectId: fixture.projectId,
          page: 1,
          pageSize: 25,
          search: 'release',
        });
        // Assert
        expect(first.items.map((stage) => stage.questionText)).toEqual(['First', 'Second']);
        expect(second.items.map((stage) => stage.questionText)).toEqual(['Third']);
        expect(first.totalCount).toBe(3);
        expect(predictionPage.items.map((stage) => stage.promptText)).toEqual(['Third']);
        expect(predictionPage.totalCount).toBe(3);
        expect((await fixture.questions.findByQuizId(quiz.id, { page: 9, pageSize: 2 })).items).toEqual([]);
        expect(catalog).toMatchObject({
          overallCount: 2,
          totalCount: 1,
          items: [{ gameId: quiz.gameId, stageCount: 3 }],
        });
        await fixture.database.update(games).set({ deletedAt: new Date() });
        expect(await fixture.questions.findByQuizId(quiz.id, { page: 1, pageSize: 2 })).toMatchObject({
          totalCount: 0,
          items: [],
        });
        expect(await fixture.prompts.findByPredictionId(prediction.id, { page: 1, pageSize: 2 })).toMatchObject({
          totalCount: 0,
          items: [],
        });
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'serializes insertion and reordering without losing answers or violating unique positions',
    async () => {
      // Arrange
      const fixture = await GamePersistenceFixture.open(url);
      try {
        const quiz = await fixture.quizzes.create({
          projectId: fixture.projectId,
          title: 'Ordering',
          description: null,
        });
        const [first, second] = await Promise.all([
          fixture.questions.create(quiz.id, fixture.question({ questionText: 'First', position: -10 })),
          fixture.questions.create(quiz.id, fixture.question({ questionText: 'Second' })),
        ]);
        // Act: move the last question to the first slot and insert between them.
        await fixture.questions.update(second.id, fixture.question({ questionText: 'Moved', position: -1 }));
        const inserted = await fixture.questions.create(
          quiz.id,
          fixture.question({ questionText: 'Middle', position: 1 }),
        );
        // Assert
        const page = await fixture.questions.findByQuizId(quiz.id, { page: 1, pageSize: 25 });
        expect(page.items.map(({ id, position }) => ({ id, position }))).toEqual([
          { id: second.id, position: 0 },
          { id: inserted.id, position: 1 },
          { id: first.id, position: 2 },
        ]);
        expect(page.items[0].answers).toHaveLength(1);
        await fixture.questions.delete(inserted.id);
        expect(
          (await fixture.questions.findByQuizId(quiz.id, { page: 1, pageSize: 25 })).items.map(
            (stage) => stage.position,
          ),
        ).toEqual([0, 1]);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'rejects deletion with finished party history and permits source-question edits',
    async () => {
      // Arrange
      const fixture = await GamePersistenceFixture.open(url);
      try {
        const quiz = await fixture.quizzes.create({
          projectId: fixture.projectId,
          title: 'History',
          description: null,
        });
        const prediction = await fixture.predictions.create({
          projectId: fixture.projectId,
          title: 'Prediction history',
          description: null,
        });
        await fixture.database.insert(parties).values([
          {
            gameId: quiz.gameId,
            hostId: fixture.hostId,
            pin: '123456',
            status: DatabasePartyStatus.ENDED,
            settings: {},
            themeDocument: {},
          },
          {
            gameId: prediction.gameId,
            hostId: fixture.hostId,
            pin: '654321',
            status: DatabasePartyStatus.ACTIVE,
            settings: {},
            themeDocument: {},
          },
        ]);
        const question = await fixture.questions.create(quiz.id, fixture.question());
        // Act + Assert: the repository enforces the rule inside its transaction, independently of a UI preflight.
        await expect(fixture.quizzes.delete(quiz.id)).rejects.toThrow(QuizErrorCode.QUIZ_HAS_PARTIES);
        await expect(fixture.predictions.delete(prediction.id)).rejects.toThrow(
          PredictionErrorCode.PREDICTION_HAS_PARTIES,
        );
        await fixture.questions.update(question.id, fixture.question({ questionText: 'Edited source' }));
        expect((await fixture.questions.findById(question.id))?.questionText).toBe('Edited source');
        await fixture.questions.delete(question.id);
        expect(await fixture.questions.findById(question.id)).toBeNull();
        expect(await fixture.quizzes.findById(quiz.id)).not.toBeNull();
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'rolls back expired media replacement and retains media referenced by played content',
    async () => {
      // Arrange
      const fixture = await GamePersistenceFixture.open(url);
      try {
        const quiz = await fixture.quizzes.create({ projectId: fixture.projectId, title: 'Media', description: null });
        const first = await fixture.asset('first');
        const second = await fixture.asset('second');
        const expired = await fixture.asset('expired', new Date(0));
        const question = await fixture.questions.create(quiz.id, fixture.question({ media: first }));
        // Act + Assert: failure cannot erase the previous question or asset.
        await expect(
          fixture.questions.update(
            question.id,
            fixture.question({ questionText: 'Invalid replacement', media: expired }),
          ),
        ).rejects.toThrow('MEDIA_UNAVAILABLE');
        expect(await fixture.questions.findById(question.id)).toMatchObject({
          questionText: 'Question',
          media: { id: first.id },
        });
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
        await fixture.database.insert(partyMediaAssets).values({ partyId: party.id, mediaAssetId: first.id });
        await fixture.questions.update(question.id, fixture.question({ media: second }));
        expect(
          await fixture.database
            .select({ status: mediaAssets.status })
            .from(mediaAssets)
            .where(eq(mediaAssets.id, first.id)),
        ).toEqual([{ status: 'ready' }]);
        await fixture.questions.update(question.id, fixture.question({ media: null }));
        expect(
          await fixture.database
            .select({ asset: questions.mediaAssetId })
            .from(questions)
            .where(eq(questions.id, question.id)),
        ).toEqual([{ asset: null }]);
        expect(
          await fixture.database
            .select({ status: mediaAssets.status })
            .from(mediaAssets)
            .where(eq(mediaAssets.id, second.id)),
        ).toEqual([{ status: 'retired' }]);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'serializes competing media replacements and retires only the superseded asset',
    async () => {
      const fixture = await GamePersistenceFixture.open(url);
      try {
        const quiz = await fixture.quizzes.create({
          projectId: fixture.projectId,
          title: 'Concurrent media',
          description: null,
        });
        const question = await fixture.questions.create(quiz.id, fixture.question());
        const first = await fixture.asset('first');
        const second = await fixture.asset('second');
        await Promise.all([
          fixture.questions.update(question.id, fixture.question({ media: first })),
          fixture.questions.update(question.id, fixture.question({ media: second })),
        ]);
        const saved = await fixture.questions.findById(question.id);
        const assets = await fixture.database.select().from(mediaAssets);
        expect(assets.filter((asset) => asset.status === 'ready').map((asset) => asset.id)).toEqual([saved?.media?.id]);
        expect(assets.filter((asset) => asset.status === 'retired')).toHaveLength(1);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );
});
