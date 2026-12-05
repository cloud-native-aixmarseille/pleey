import assert from 'node:assert/strict';
import { count, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { DatabaseReadiness } from './database-readiness.js';
import { migrateDatabase } from './migrate-database.js';
import {
  authAccounts,
  authSessions,
  installationState,
  organizationMembers,
  parties,
  partyParticipants,
  questionAnswers,
  scores,
  users,
} from './schema.js';
import { NativeDatabaseFixture } from './test-utils/native-database.fixture.js';
import { PreviousInstallationFixture } from './test-utils/previous-installation.fixture.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('PostgreSQL migration', () => {
  it.skipIf(!serverUrl)(
    'preserves previous release data, blocks incomplete activation and resumes without replacing credentials',
    async () => {
      // Arrange: real unchanged migration history and representative retained data.
      assert(serverUrl);
      const fixture = new NativeDatabaseFixture();
      const database = await fixture.open(serverUrl, 'previous');
      const previous = new PreviousInstallationFixture();
      try {
        await previous.seed(database);
        // Act: simulate a failure after SQL migration, before native credential initialization finishes.
        await expect(
          migrateDatabase(database, async () => {
            throw new Error('FINALIZATION_INTERRUPTED');
          }),
        ).rejects.toThrow('FINALIZATION_INTERRUPTED');
        expect(await database.select().from(installationState)).toEqual([]);
        await expect(new DatabaseReadiness(database, { log: () => {} }).wait({ timeoutMs: 50 })).rejects.toThrow(
          'DATABASE_READINESS_TIMEOUT',
        );
        await migrateDatabase(database, async (target) => {
          await target
            .update(authAccounts)
            .set({ password: 'native-initialized' })
            .where(eq(authAccounts.userId, previous.userId));
        });
        // A repeated migration may not erase credentials reset since the original import.
        await database.update(authAccounts).set({ password: 'replacement-credential' });
        await migrateDatabase(database, async () => {});

        // Assert: identity, permission, content, historical scores and private-party policy survive.
        expect(
          await database.select({ id: users.id, email: users.email, updatedAt: users.updatedAt }).from(users),
        ).toEqual([
          { id: previous.userId, email: 'maintainer@example.test', updatedAt: new Date('2026-01-02T03:04:05.123Z') },
        ]);
        expect(
          await database
            .select({ role: organizationMembers.role, user: organizationMembers.userId })
            .from(organizationMembers),
        ).toEqual([{ role: 'owner', user: previous.userId }]);
        expect(
          await database.select({ id: questionAnswers.id, text: questionAnswers.text }).from(questionAnswers),
        ).toEqual([{ id: previous.answerId, text: 'Retained answer' }]);
        expect(
          await database
            .select({ id: scores.id, points: scores.points, context: scores.context })
            .from(scores)
            .orderBy(scores.points),
        ).toEqual([
          { id: previous.guestScoreId, points: 800, context: { oldAnswers: [2] } },
          {
            id: previous.userScoreId,
            points: 1500,
            context: {
              oldAnswers: [1],
              stageHistory: [{ earnedPoints: 1000 }, { earnedPoints: 0 }, { earnedPoints: 500 }],
            },
          },
        ]);
        expect(await database.select({ facts: scores.scoringFacts }).from(scores).orderBy(scores.points)).toEqual([
          { facts: { version: 0, correctStages: 1 } },
          { facts: { version: 0, correctStages: 2 } },
        ]);
        expect(
          await database
            .select({ user: partyParticipants.userId, name: partyParticipants.displayName })
            .from(partyParticipants)
            .orderBy(partyParticipants.displayName),
        ).toEqual([
          { user: null, name: 'Guest player' },
          { user: previous.userId, name: 'maintainer' },
        ]);
        expect(
          await database
            .select({ private: parties.isPrivate, reset: parties.passwordResetRequired, hash: parties.passwordHash })
            .from(parties)
            .where(eq(parties.id, previous.waitingPartyId)),
        ).toEqual([{ private: true, reset: true, hash: null }]);
        expect(
          await database
            .select({ context: parties.legacyContext })
            .from(parties)
            .where(eq(parties.id, previous.endedPartyId)),
        ).toEqual([{ context: { recorded: 'history' } }]);
        expect(await database.select({ count: count() }).from(authSessions)).toEqual([{ count: 0 }]);
        expect(await database.select({ password: authAccounts.password }).from(authAccounts)).toEqual([
          { password: 'replacement-credential' },
        ]);
        expect(await database.select({ ready: installationState.dataReady }).from(installationState)).toEqual([
          { ready: true },
        ]);
        await new DatabaseReadiness(database, { log: () => {} }).wait({ timeoutMs: 5000 });
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!serverUrl)(
    'rejects altered provenance and an active-party cutover without losing existing data',
    async () => {
      // Arrange
      assert(serverUrl);
      const fixture = new NativeDatabaseFixture();
      const database = await fixture.open(serverUrl, 'previous');
      const previous = new PreviousInstallationFixture();
      try {
        await previous.seed(database);
        await database.execute(
          sql`UPDATE _prisma_migrations SET finished_at = NULL WHERE migration_name = '000000000000_init'`,
        );
        // Act + Assert: neither invalid history nor an unfinished party may be silently baselined.
        await expect(migrateDatabase(database, async () => {})).rejects.toThrow('DATABASE_PREVIOUS_MIGRATION_MISMATCH');
        await database.execute(sql`UPDATE _prisma_migrations SET finished_at = now()`);
        await database.execute(sql`UPDATE parties SET status = 'playing' WHERE id = ${previous.waitingPartyId}`);
        await expect(migrateDatabase(database, async () => {})).rejects.toThrow();
        expect(await database.execute(sql`SELECT points FROM scores ORDER BY points`)).toMatchObject({
          rows: [{ points: 800 }, { points: 1500 }],
        });
        expect(await database.execute(sql`SELECT password FROM user_authentications`)).toMatchObject({
          rows: [{ password: '$2b$legacy-disabled' }],
        });
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );
});
