import {
  DatabaseMediaAssetStatus,
  FileStagingState,
  media,
  mediaAssets,
  parties,
  partyMediaAssets,
  questions,
  stagedFiles,
  themeAssets,
} from '@pleey/backend-database/schema';
import { MEDIA_ERROR_DEFINITIONS, MediaErrorCode } from '@pleey/backend-media/contracts';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { ProcessingStatus } from '@pleey/domain/processing';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { MediaStorageMigrationFailure } from '../../application/media/media-storage-migration.js';
import { UpgradeStoredMediaUseCase } from '../../application/media/use-cases/upgrade-stored-media-use-case.js';
import { LegacyMediaPurpose } from '../../domain/legacy-media-purpose.js';
import { MediaStorageMigrationFixture } from '../../test-utils/media-storage-migration.fixture.js';
import { legacyQuestions, legacyThemeAssets } from '../database/legacy-schema.js';
import { mediaStorageMigrations } from '../database/upgrade-schema.js';

describe('DrizzleMediaStorageMigration', () => {
  it('discovers more than one bounded page without waiting for another maintenance schedule', async ({
    onTestFinished,
  }) => {
    // Arrange - existing installations can have more media than one SQL discovery batch.
    const fixture = await MediaStorageMigrationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const { database } = fixture.processing;
    for (let index = 0; index < 51; index++) await fixture.seed(LegacyMediaPurpose.THEME_ASSET);
    // Act
    await fixture.migrations.reconcile(new AbortController().signal);
    // Assert
    expect(await database.select({ id: mediaStorageMigrations.id }).from(mediaStorageMigrations)).toHaveLength(51);
    await new UpgradeStoredMediaUseCase(fixture.migrations, fixture.migrate).execute(new AbortController().signal);
    expect(await fixture.migrations.pending()).toEqual([]);
    expect(await database.select().from(mediaAssets)).toHaveLength(51);
  });
  it('converts once, retains shared avatar bytes and normalizes only played media representation', async ({
    onTestFinished,
  }) => {
    // Arrange
    const fixture = await MediaStorageMigrationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const { database, questionId } = fixture.processing;
    const { original, targetId } = await fixture.seed(LegacyMediaPurpose.QUESTION, true);
    const party = await fixture.played(original.id);
    const signal = new AbortController().signal;
    // Act
    await Promise.all([fixture.migrations.reconcile(signal), fixture.migrations.reconcile(signal)]);
    await Promise.all([fixture.migrate.execute(targetId, signal), fixture.migrate.execute(targetId, signal)]);
    // Assert
    expect(
      await database
        .select({ media: questions.mediaAssetId, legacy: legacyQuestions.mediaId })
        .from(questions)
        .where(eq(questions.id, questionId)),
    ).toEqual([{ media: targetId, legacy: null }]);
    expect(await database.select({ id: mediaAssets.id }).from(mediaAssets)).toEqual([{ id: targetId }]);
    expect(await database.select({ id: media.id }).from(media)).toEqual([{ id: original.id }]);
    expect(await database.select().from(partyMediaAssets)).toEqual([{ partyId: party.id, mediaAssetId: targetId }]);
    expect(await database.select({ played: parties.playedContent }).from(parties)).toEqual([
      {
        played: {
          stages: [
            {
              label: 'Retained stage',
              points: 1000,
              media: { id: targetId, mimeType: 'image/webp', uri: `/api/media/${targetId}` },
            },
          ],
        },
      },
    ]);
    // A previous background copy can have a committed output but historical references still need normalization.
    await database.update(parties).set({ playedContent: party.playedContent }).where(eq(parties.id, party.id));
    const processed = fixture.processor.process.mock.calls.length;
    await fixture.migrate.execute(targetId, signal);
    expect(fixture.processor.process).toHaveBeenCalledTimes(processed);
    expect(await fixture.migrations.pending()).toEqual([]);
    expect(await fixture.issuer.issue(targetId, party.id)).toMatchObject({
      uri: `/api/media/${targetId}?partyId=${party.id}`,
    });
  });
  it('keeps converted media visible while a newer replacement is pending or fails', async ({ onTestFinished }) => {
    // Arrange: a pending business submission must not discard the last usable media during a release upgrade.
    const fixture = await MediaStorageMigrationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const { database, submissions } = fixture.processing;
    const { targetId } = await fixture.seed();
    const replacement = fixture.processing.request();
    await submissions.accept(replacement, 'replacement.png', await fixture.processing.input());
    const signal = new AbortController().signal;
    // Act
    await fixture.migrations.reconcile(signal);
    await fixture.migrate.execute(targetId, signal);
    // Assert: the replacement remains queued and owns the future publication; the current media stays usable.
    expect(
      await database
        .select({ media: questions.mediaAssetId, pending: questions.mediaProcessingSubmissionId })
        .from(questions),
    ).toEqual([{ media: targetId, pending: replacement.id }]);
    await submissions.fail(replacement.id, MediaProcessingErrorCode.INVALID_INPUT);
    expect(await database.select({ media: questions.mediaAssetId }).from(questions)).toEqual([{ media: targetId }]);
  });

  it('retries failed publication without deleting the original and releases an exclusive theme original after success', async ({
    onTestFinished,
  }) => {
    // Arrange
    const fixture = await MediaStorageMigrationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const { database } = fixture.processing;
    const { original, targetId } = await fixture.seed(LegacyMediaPurpose.THEME_ASSET);
    const signal = new AbortController().signal;
    await fixture.migrations.reconcile(signal);
    const publication = vi.spyOn(fixture.migrations, 'publish').mockRejectedValueOnce(new Error('COMMIT_UNAVAILABLE'));
    onTestFinished(() => publication.mockRestore());
    // Act + Assert: a native retry retains its durable input and uses the same operation identity.
    await expect(fixture.migrate.execute(targetId, signal)).rejects.toThrow('COMMIT_UNAVAILABLE');
    expect(await database.select({ id: media.id }).from(media)).toEqual([{ id: original.id }]);
    expect(
      await database.select({ old: legacyThemeAssets.mediaId, file: themeAssets.mediaAssetId }).from(themeAssets),
    ).toEqual([{ old: original.id, file: null }]);
    await fixture.migrate.execute(targetId, signal);
    expect(
      await database.select({ old: legacyThemeAssets.mediaId, file: themeAssets.mediaAssetId }).from(themeAssets),
    ).toEqual([{ old: null, file: targetId }]);
    expect(await database.select().from(media)).toEqual([]);
    expect(await database.select({ status: mediaStorageMigrations.status }).from(mediaStorageMigrations)).toEqual([
      { status: ProcessingStatus.SUCCEEDED },
    ]);
  });
  it('blocks invalid conversion and retains its source bytes for correction', async ({ onTestFinished }) => {
    // Arrange
    const fixture = await MediaStorageMigrationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const { database } = fixture.processing;
    const { original, targetId } = await fixture.seed();
    const signal = new AbortController().signal;
    await fixture.migrations.reconcile(signal);
    fixture.processor.process.mockRejectedValueOnce(
      createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.INVALID_MEDIA]),
    );
    // Act + Assert: invalid media must not permit activation.
    await expect(fixture.migrate.execute(targetId, signal)).rejects.toMatchObject({
      code: MediaErrorCode.INVALID_MEDIA,
    });
    // Assert
    expect(
      await database
        .select({ status: mediaStorageMigrations.status, code: mediaStorageMigrations.failureCode })
        .from(mediaStorageMigrations),
    ).toEqual([{ status: ProcessingStatus.FAILED, code: MediaStorageMigrationFailure.INVALID_SOURCE }]);
    expect(await database.select({ id: media.id }).from(media)).toEqual([{ id: original.id }]);
    expect(await database.select().from(mediaAssets)).toEqual([]);
  });
  it('protects question, theme and historical files while reclaiming an unreferenced ready file', async ({
    onTestFinished,
  }) => {
    // Arrange
    const fixture = await MediaStorageMigrationFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const { database, staging, files } = fixture.processing;
    const question = await fixture.seed();
    const theme = await fixture.seed(LegacyMediaPurpose.THEME_ASSET);
    await fixture.played(question.original.id);
    const signal = new AbortController().signal;
    await fixture.migrations.reconcile(signal);
    await fixture.migrate.execute(question.targetId, signal);
    await fixture.migrate.execute(theme.targetId, signal);
    const orphan = await fixture.orphan();
    // Act
    await fixture.cleanup.execute(signal);
    const retired = await database
      .select({ status: mediaAssets.status })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, orphan.asset.id));
    await database
      .update(mediaAssets)
      .set({ deleteAfter: new Date(0) })
      .where(eq(mediaAssets.id, orphan.asset.id));
    await fixture.cleanup.execute(signal);
    await database
      .update(stagedFiles)
      .set({ expiresAt: new Date(0) })
      .where(eq(stagedFiles.state, FileStagingState.STAGING));
    await staging.cleanup(signal);
    // Assert
    expect(retired).toEqual([{ status: DatabaseMediaAssetStatus.RETIRED }]);
    expect(await database.select({ id: mediaAssets.id }).from(mediaAssets)).toEqual(
      expect.arrayContaining([{ id: question.targetId }, { id: theme.targetId }]),
    );
    expect(await files.storage.stat(orphan.output.reference)).toBeNull();
  });
});
