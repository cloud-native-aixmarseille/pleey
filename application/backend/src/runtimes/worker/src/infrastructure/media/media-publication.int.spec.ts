import {
  FileStagingState,
  mediaAssets,
  mediaProcessingSubmissions,
  organizationMembers,
  questions,
  stagedFiles,
  themeAssets,
} from '@pleey/backend-database/schema';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { OrganizationRole } from '@pleey/domain/organization';
import { ProcessingStatus } from '@pleey/domain/processing';
import { ThemeMediaTarget } from '@pleey/domain/theme';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { MediaPublicationFixture } from '../../test-utils/media-publication.fixture.js';

describe('DrizzleMediaProcessingSubmissions', () => {
  it('accepts once and publishes one verified result, protecting it from uncertain-commit compensation', async ({
    onTestFinished,
  }) => {
    // Arrange
    const fixture = await MediaPublicationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const request = fixture.request();
    const input = await fixture.input();
    // Act
    const accepted = await fixture.submissions.accept(request, 'question.png', input);
    const retried = await fixture.submissions.accept(request, 'question.png', await fixture.input());
    const output = await fixture.output();
    const completed = await fixture.submissions.publish(request.id, output);
    const replay = await fixture.submissions.publish(request.id, await fixture.output());
    await fixture.inputs.discard(output.reference);
    await fixture.submissions.fail(request.id, MediaProcessingErrorCode.PROCESSING_FAILED);
    // Assert
    expect(accepted.status).toBe(ProcessingStatus.QUEUED);
    expect(retried.id).toBe(accepted.id);
    expect(completed.status).toBe(ProcessingStatus.SUCCEEDED);
    expect(replay.resultAssetId).toBe(completed.resultAssetId);
    expect(await fixture.database.select().from(mediaAssets)).toHaveLength(1);
    expect(await fixture.database.select({ asset: questions.mediaAssetId }).from(questions)).toEqual([
      { asset: completed.resultAssetId },
    ]);
    expect(
      await fixture.database
        .select({ state: stagedFiles.state })
        .from(stagedFiles)
        .where(eq(stagedFiles.reference, output.reference.value)),
    ).toEqual([{ state: FileStagingState.RETAINED }]);
    expect(await fixture.files.storage.stat(output.reference)).not.toBeNull();
  });
  it('rolls back acceptance and input retention when native queue acceptance fails', async ({ onTestFinished }) => {
    // Arrange
    const fixture = await MediaPublicationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const input = await fixture.input();
    const failure = vi.spyOn(fixture.jobs, 'send').mockRejectedValueOnce(new Error('QUEUE_UNAVAILABLE'));
    onTestFinished(() => failure.mockRestore());
    // Act + Assert
    await expect(fixture.submissions.accept(fixture.request(), 'question.png', input)).rejects.toThrow(
      'QUEUE_UNAVAILABLE',
    );
    expect(await fixture.database.select().from(mediaProcessingSubmissions)).toEqual([]);
    expect(await fixture.database.select({ pending: questions.mediaProcessingSubmissionId }).from(questions)).toEqual([
      { pending: null },
    ]);
    expect(await fixture.database.select({ state: stagedFiles.state }).from(stagedFiles)).toEqual([
      { state: FileStagingState.STAGING },
    ]);
  });
  it('rejects conflicting identity reuse and cannot publish a superseded request', async ({ onTestFinished }) => {
    // Arrange
    const fixture = await MediaPublicationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const original = fixture.request();
    await fixture.submissions.accept(original, 'question.png', await fixture.input());
    await fixture.submissions.begin(original.id);
    // Act + Assert
    await expect(
      fixture.submissions.accept(original, 'question.png', await fixture.input(Buffer.from('different'))),
    ).rejects.toThrow(MediaProcessingErrorCode.CONFLICT);
    const replacement = fixture.request();
    await fixture.submissions.accept(replacement, 'question.png', await fixture.input());
    await fixture.submissions.publish(original.id, await fixture.output());
    expect((await fixture.submissions.find(original.id))?.failureCode).toBe(MediaProcessingErrorCode.SUPERSEDED);
    expect(await fixture.database.select().from(mediaAssets)).toEqual([]);
    expect(await fixture.database.select({ pending: questions.mediaProcessingSubmissionId }).from(questions)).toEqual([
      { pending: replacement.id },
    ]);
  });
  it.for(['membership', 'target'] as const)('rechecks %s before publication', async (removed, { onTestFinished }) => {
    // Arrange
    const fixture = await MediaPublicationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const request = fixture.request();
    await fixture.submissions.accept(request, 'question.png', await fixture.input());
    await fixture.submissions.begin(request.id);
    // Act
    if (removed === 'membership') await fixture.database.update(organizationMembers).set({ deletedAt: new Date() });
    else await fixture.database.delete(questions).where(eq(questions.id, fixture.questionId));
    // Assert
    await expect(fixture.submissions.publish(request.id, await fixture.output())).rejects.toThrow(
      MediaProcessingErrorCode.ACCESS_REVOKED,
    );
    expect(await fixture.database.select().from(mediaAssets)).toEqual([]);
  });
  it('publishes a theme asset in the same transaction and rechecks its management permission', async ({
    onTestFinished,
  }) => {
    // Arrange
    const fixture = await MediaPublicationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const request = fixture.request(ThemeMediaTarget.ASSET);
    await fixture.submissions.accept(request, 'background.png', await fixture.input());
    await fixture.database.update(organizationMembers).set({ role: OrganizationRole.MEMBER });
    // Act + Assert
    await expect(fixture.submissions.publish(request.id, await fixture.output())).rejects.toThrow(
      MediaProcessingErrorCode.ACCESS_REVOKED,
    );
    await fixture.database.update(organizationMembers).set({ role: OrganizationRole.OWNER });
    const result = await fixture.submissions.publish(request.id, await fixture.output());
    expect(
      await fixture.database.select({ id: themeAssets.id, file: themeAssets.mediaAssetId }).from(themeAssets),
    ).toEqual([{ id: result.resultAssetId, file: result.resultAssetId }]);
  });
});
