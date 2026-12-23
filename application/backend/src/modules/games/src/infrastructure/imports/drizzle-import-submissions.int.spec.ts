import {
  FileStagingState,
  games,
  importSubmissions,
  organizationMembers,
  questions,
  stagedFiles,
} from '@pleey/backend-database/schema';
import { GameType } from '@pleey/domain/game';
import { ProcessingStatus } from '@pleey/domain/processing';
import { count, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ImportSubmissionErrorCode } from '../../domain/imports/enums/import-submission-error-code.enum.js';
import { ImportSubmissionFixture } from '../../test-utils/fixtures/integration/import-submission.fixture.js';
import { IMPORT_QUEUE } from './import-queue.js';

describe('DrizzleImportSubmissions', () => {
  it('reconciles an uncertain acceptance and duplicate publication into one job and one complete game', async ({
    onTestFinished,
  }) => {
    // Arrange + Act + Assert
    const fixture = await ImportSubmissionFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const request = fixture.request();
    const first = await fixture.submissions.accept(request, await fixture.input());
    const replay = await fixture.submissions.accept(request, await fixture.input());
    expect(replay.id).toBe(first.id);
    expect(await fixture.jobs.findJobs(IMPORT_QUEUE, { id: request.id })).toHaveLength(1);
    await expect(
      fixture.submissions.accept({ ...request, title: 'Changed request' }, await fixture.input()),
    ).rejects.toThrow(ImportSubmissionErrorCode.CONFLICT);

    const publication = {
      gameType: GameType.Quiz,
      questions: [fixture.games.question(), fixture.games.question({ questionText: 'Second' })],
    } as const;
    await fixture.submissions.begin(request.id);
    const result = await fixture.submissions.publish(request.id, publication);
    expect(result.status).toBe(ProcessingStatus.SUCCEEDED);
    expect((await fixture.submissions.publish(request.id, publication)).resultGameId).toBe(result.resultGameId);
    expect(await fixture.games.database.select({ total: count() }).from(games)).toEqual([{ total: 1 }]);
    expect(await fixture.games.database.select({ total: count() }).from(questions)).toEqual([{ total: 2 }]);
    await fixture.submissions.fail(request.id, ImportSubmissionErrorCode.PROCESSING_FAILED);
    expect((await fixture.submissions.find(request.id))?.status).toBe(ProcessingStatus.SUCCEEDED);
  });

  it('rolls back submission and input retention when native queue acceptance fails', async ({ onTestFinished }) => {
    // Arrange + Act + Assert
    const fixture = await ImportSubmissionFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const request = fixture.request();
    const input = await fixture.input();
    // Remove native queue metadata after its startup cache was loaded. The accepted work
    // must roll back when the actual INSERT cannot enqueue it.
    await fixture.games.database.execute(sql`DELETE FROM pgboss.queue WHERE name = ${IMPORT_QUEUE}`);

    await expect(fixture.submissions.accept(request, input)).rejects.toThrow();
    expect(await fixture.games.database.select().from(importSubmissions)).toEqual([]);
    expect(
      await fixture.games.database
        .select({ state: stagedFiles.state })
        .from(stagedFiles)
        .where(eq(stagedFiles.reference, input.reference)),
    ).toEqual([{ state: FileStagingState.STAGING }]);
  });

  it('rejects publication and receipt replay after membership revocation', async ({ onTestFinished }) => {
    // Arrange + Act + Assert
    const fixture = await ImportSubmissionFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const request = fixture.request();
    await fixture.submissions.accept(request, await fixture.input());
    await fixture.games.database
      .update(organizationMembers)
      .set({ deletedAt: new Date() })
      .where(eq(organizationMembers.userId, request.userId));

    await expect(
      fixture.submissions.publish(request.id, { gameType: GameType.Quiz, questions: [fixture.games.question()] }),
    ).rejects.toThrow(ImportSubmissionErrorCode.ACCESS_REVOKED);
    await expect(fixture.submissions.accept(request, await fixture.input())).rejects.toThrow(
      ImportSubmissionErrorCode.ACCESS_REVOKED,
    );
    expect(await fixture.games.database.select().from(games)).toEqual([]);
  });
  it('restores expired native delivery while preserving the original receipt and input', async ({ onTestFinished }) => {
    // Arrange - native queue retention may remove work during an extended disabled interval.
    const fixture = await ImportSubmissionFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const request = fixture.request();
    const accepted = await fixture.submissions.accept(request, await fixture.input());
    await fixture.jobs.deleteJob(IMPORT_QUEUE, request.id);
    // Act
    await fixture.recovery().reconcile(new AbortController().signal);
    // Assert
    expect(await fixture.jobs.findJobs(IMPORT_QUEUE, { id: request.id })).toHaveLength(1);
    expect((await fixture.submissions.find(request.id))?.input).toEqual(accepted.input);
    await fixture.jobs.cancel(IMPORT_QUEUE, request.id);
    await fixture.recovery().reconcile(new AbortController().signal);
    expect((await fixture.submissions.find(request.id))?.status).toBe(ProcessingStatus.FAILED);
  });
});
