import { once } from 'node:events';
import { FileReference } from '@pleey/backend-file-storage/contracts';
import { MEDIA_PROCESSING_QUEUE } from '@pleey/backend-media/infrastructure';
import { ProcessingStatus } from '@pleey/domain/processing';
import { ThemeMediaTarget } from '@pleey/domain/theme';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createImageMediaFixture } from '../../test-utils/media-processing.fixture.js';
import { MediaWorkerFixture } from '../../test-utils/media-worker.fixture.js';

describe('MediaConsumer', () => {
  it.skipIf(!process.env.PLEEY_TEST_DATABASE_URL)(
    'recovers interrupted native deliveries without publishing late storage results',
    async ({ onTestFinished }) => {
      // Arrange - force real writes to finish just as each consumer loses its polling slot.
      const fixture = await MediaWorkerFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
      onTestFinished(() => fixture.close());
      await fixture.media.jobs.updateQueue(MEDIA_PROCESSING_QUEUE, { retryDelay: 0 });
      const source = await createImageMediaFixture();
      const input = await fixture.media.inputs.stage(
        fixture.media.files.source(source.content),
        source.mimeType,
        5 * 1024 * 1024,
      );
      const request = fixture.media.request(ThemeMediaTarget.ASSET);
      await fixture.media.submissions.accept(request, 'interrupted.png', input);

      // Act - keep the real decoder, storage, queue retries and transaction boundaries.
      for (let attempt = 0; attempt < 2; attempt++) {
        const prepared = Promise.withResolvers<void>();
        await fixture.start((files) => {
          const prepare = files.prepareOutput.bind(files);
          files.prepareOutput = async (processed, signal, limit) => {
            const output = await prepare(processed, signal, limit);
            prepared.resolve();
            if (!signal.aborted) await once(signal, 'abort', { signal: AbortSignal.timeout(5000) });
            return output;
          };
        });
        await prepared.promise;
        await fixture.stop();
        expect(await fixture.media.database.query.mediaAssets.findMany()).toHaveLength(0);
      }
      await fixture.start();

      // Assert - a replacement resumes the same acceptance and publishes once.
      await expect
        .poll(async () => (await fixture.media.submissions.find(request.id))?.status, { timeout: 8000 })
        .toBe(ProcessingStatus.SUCCEEDED);
      expect(await fixture.media.database.query.mediaAssets.findMany()).toHaveLength(1);
      expect(await fixture.media.database.query.themeAssets.findMany()).toHaveLength(1);
    },
    25000,
  );

  it('processes accepted input through the production worker and publishes one verified theme asset', async ({
    onTestFinished,
  }) => {
    // Arrange - actual Nest permissions, native job delivery, decoder, filesystem and database.
    const fixture = await MediaWorkerFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const source = await createImageMediaFixture();
    const input = await fixture.media.inputs.stage(
      fixture.media.files.source(source.content),
      source.mimeType,
      5 * 1024 * 1024,
    );
    const request = fixture.media.request(ThemeMediaTarget.ASSET);
    await fixture.media.submissions.accept(request, 'theme.png', input);
    // Act
    await fixture.start();
    // Assert
    await expect
      .poll(async () => (await fixture.media.submissions.find(request.id))?.status, { timeout: 5000 })
      .toBe(ProcessingStatus.SUCCEEDED);
    const asset = await fixture.media.database.query.mediaAssets.findFirst();
    expect(asset).toMatchObject({ mimeType: 'image/webp', width: 320, height: 180 });
    if (!asset) throw new Error('MEDIA_ASSET_NOT_PUBLISHED');
    const chunks: Uint8Array[] = [];
    for await (const chunk of fixture.media.files.storage.read(new FileReference(asset.objectKey))) chunks.push(chunk);
    expect(await sharp(Buffer.concat(chunks)).metadata()).toMatchObject({ format: 'webp', width: 320, height: 180 });
    expect(await fixture.media.database.query.themeAssets.findMany()).toMatchObject([
      { mediaAssetId: asset?.id, organizationId: fixture.media.organizationId },
    ]);
  });
});
