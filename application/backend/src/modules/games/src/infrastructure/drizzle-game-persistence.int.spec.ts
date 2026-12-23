import {
  DatabasePartyStatus,
  games,
  organizationMembers,
  organizations,
  parties,
} from '@pleey/backend-database/schema';
import { ProjectErrorCode } from '@pleey/backend-workspaces/domain';
import { PredictionErrorCode, QuizErrorCode } from '@pleey/domain/errors';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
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
        const quiz = await fixture.quizzes.createWithQuestions(fixture.hostId, {
          projectId: fixture.projectId,
          title: 'Release quiz',
          description: null,
          questions: [
            fixture.question({ questionText: 'First' }),
            fixture.question({ questionText: 'Second' }),
            fixture.question({ questionText: 'Third' }),
          ],
        });
        const prediction = await fixture.predictions.createWithPrompts(fixture.hostId, {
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
        const quiz = await fixture.quizzes.create(fixture.hostId, {
          projectId: fixture.projectId,
          title: 'Ordering',
          description: null,
        });
        const [first, second] = await Promise.all([
          fixture.questions.create(fixture.hostId, quiz.id, fixture.question({ questionText: 'First', position: -10 })),
          fixture.questions.create(fixture.hostId, quiz.id, fixture.question({ questionText: 'Second' })),
        ]);
        // Act: move the last question to the first slot and insert between them.
        await fixture.questions.update(
          fixture.hostId,
          second.id,
          fixture.question({ questionText: 'Moved', position: -1 }),
        );
        const inserted = await fixture.questions.create(
          fixture.hostId,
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
        await fixture.questions.delete(fixture.hostId, inserted.id);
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
        const quiz = await fixture.quizzes.create(fixture.hostId, {
          projectId: fixture.projectId,
          title: 'History',
          description: null,
        });
        const prediction = await fixture.predictions.create(fixture.hostId, {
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
        const question = await fixture.questions.create(fixture.hostId, quiz.id, fixture.question());
        // Act + Assert: the repository enforces the rule inside its transaction, independently of a UI preflight.
        await expect(fixture.quizzes.delete(fixture.hostId, quiz.id)).rejects.toThrow(QuizErrorCode.QUIZ_HAS_PARTIES);
        await expect(fixture.predictions.delete(fixture.hostId, prediction.id)).rejects.toThrow(
          PredictionErrorCode.PREDICTION_HAS_PARTIES,
        );
        await fixture.questions.update(
          fixture.hostId,
          question.id,
          fixture.question({ questionText: 'Edited source' }),
        );
        expect((await fixture.questions.findById(question.id))?.questionText).toBe('Edited source');
        await fixture.questions.delete(fixture.hostId, question.id);
        expect(await fixture.questions.findById(question.id)).toBeNull();
        expect(await fixture.quizzes.findById(quiz.id)).not.toBeNull();
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );
});

it.skipIf(!serverUrl)(
  'rechecks access when an editor waits behind membership revocation',
  async ({ onTestFinished }) => {
    // Arrange
    const fixture = await GamePersistenceFixture.open(serverUrl);
    onTestFinished(() => fixture.close());
    const { database, hostId, projectId, quizzes, predictions } = fixture;
    const data = { projectId, title: 'Original', description: null };
    const quiz = await quizzes.create(hostId, data);
    const prediction = await predictions.create(hostId, data);

    // Act - The fixture owns both connections. Wait for the second backend to queue behind the workspace lock.
    let deletion: Promise<void> | undefined;
    await database.transaction(async (transaction) => {
      await transaction.select().from(organizations).for('update');
      await transaction.delete(organizationMembers);
      deletion = quizzes.delete(hostId, quiz.id);
      await vi.waitFor(
        async () => {
          const locks = await transaction.execute(sql`select 1 from pg_locks
        where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`);
          expect(locks.rows.length).toBeGreaterThan(0);
        },
        { timeout: 3000 },
      );
    });

    // Assert
    await expect(deletion).rejects.toThrow(ProjectErrorCode.PROJECT_NOT_FOUND);
    await expect(predictions.update(hostId, prediction.id, { title: 'Changed', description: null })).rejects.toThrow(
      ProjectErrorCode.PROJECT_NOT_FOUND,
    );
    await expect(fixture.questions.create(hostId, quiz.id, fixture.question())).rejects.toThrow(
      ProjectErrorCode.PROJECT_NOT_FOUND,
    );
    await expect(predictions.create(hostId, data)).rejects.toThrow(ProjectErrorCode.PROJECT_NOT_FOUND);
    expect(await quizzes.findById(quiz.id)).toMatchObject({ title: data.title, questionCount: 0 });
    expect((await predictions.findById(prediction.id))?.title).toBe(data.title);
  },
  30000,
);
