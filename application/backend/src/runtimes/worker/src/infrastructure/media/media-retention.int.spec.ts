import {
  DatabaseMediaAssetStatus,
  FileStagingState,
  mediaAssets,
  partyMediaAssets,
  questions,
  stagedFiles,
} from '@pleey/backend-database/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { MediaWorkerFixture } from '../../test-utils/media-worker.fixture.js';

describe('DrizzleMediaAssetMaintenance', () => {
  it('keeps played media pinned, then retires unreferenced media before releasing its file lease', async ({
    onTestFinished,
  }) => {
    // Arrange: real foreign keys, locked selection and file retention must agree.
    const worker = await MediaWorkerFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => worker.close());
    const fixture = worker.media;
    const request = fixture.request();
    await fixture.submissions.accept(request, 'question.png', await fixture.input());
    const output = await fixture.output();
    const submission = await fixture.submissions.publish(request.id, output);
    if (!submission.resultAssetId) throw new Error('Expected published asset');
    await fixture.pinMedia(submission.resultAssetId);
    await fixture.database.update(questions).set({ mediaAssetId: null }).where(eq(questions.id, fixture.questionId));
    // Compile the actual maintenance pool without media-processing consumers.
    const cleanup = await worker.maintenance();
    // Act + Assert
    await cleanup.execute();
    expect(await fixture.database.select({ status: mediaAssets.status }).from(mediaAssets)).toEqual([
      { status: DatabaseMediaAssetStatus.READY },
    ]);
    await fixture.database.delete(partyMediaAssets);
    await cleanup.execute();
    expect(await fixture.database.select({ status: mediaAssets.status }).from(mediaAssets)).toEqual([
      { status: DatabaseMediaAssetStatus.RETIRED },
    ]);
    await fixture.database.update(mediaAssets).set({ deleteAfter: new Date(0) });
    await cleanup.execute();
    expect(await fixture.database.select().from(mediaAssets)).toEqual([]);
    expect(
      await fixture.database
        .select({ state: stagedFiles.state })
        .from(stagedFiles)
        .where(eq(stagedFiles.reference, output.reference.value)),
    ).toEqual([{ state: FileStagingState.STAGING }]);
  });
});
