import { FileReference } from '@pleey/backend-file-storage/contracts';
import { MediaProcessingPurpose } from '@pleey/domain/media';
import { ProcessingStatus } from '@pleey/domain/processing';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createImageMediaFixture } from '../../test-utils/media-processing.fixture.js';
import { MediaWorkerFixture } from '../../test-utils/media-worker.fixture.js';

describe('MediaConsumer', () => {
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
    const request = fixture.media.request(MediaProcessingPurpose.THEME_ASSET);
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
