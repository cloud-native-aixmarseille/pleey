import { Buffer } from 'node:buffer';
import { QuestionMediaPolicy } from '@pleey/backend-games/domain';
import { Media, MediaErrorCode, MediaOutputPolicy } from '@pleey/backend-media/contracts';
import { ThemeMediaPolicy } from '@pleey/backend-themes/domain';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createImageMediaFixture } from '../../test-utils/media-processing.fixture.js';
import { SharpFfmpegMediaProcessor } from './sharp-ffmpeg-media-processor.js';

const CONFIG = { timeoutMs: 30000, concurrency: 2, memoryLimitMb: 512 };

describe('SharpFfmpegMediaProcessor', () => {
  it.each([
    { width: 2400, height: 1200, expected: { width: 1600, height: 800 } },
    { width: 1200, height: 2400, expected: { width: 450, height: 900 } },
    { width: 320, height: 180, expected: { width: 320, height: 180 } },
  ])('fits $width × $height inside display bounds without upscaling', async ({ width, height, expected }) => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ width, height });

    // Act
    const result = await processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);
    const metadata = await sharp(result.content).metadata();

    // Assert
    expect(result).toMatchObject({ ...expected, mimeType: 'image/webp', extension: 'webp', durationSeconds: null });
    expect(metadata).toMatchObject({ ...expected, format: 'webp' });
    expect(result.content.length).toBeLessThanOrEqual(512 * 1024);
  });

  it.each(['jpeg', 'png', 'webp'] as const)('decodes and transforms static %s uploads', async (format) => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ format });

    // Act
    const result = await processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    expect(result.mimeType).toBe('image/webp');
    expect(result.content.subarray(8, 12).toString()).toBe('WEBP');
  });

  it('preserves transparent image pixels', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ alpha: 0.5 });

    // Act
    const result = await processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);
    const { data, info } = await sharp(result.content).raw().toBuffer({ resolveWithObject: true });

    // Assert
    expect(info.channels).toBe(4);
    expect(data[3]).toBe(127);
  });

  it('applies orientation before fitting and removes metadata', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ format: 'jpeg', width: 1200, height: 600, orientation: 6 });

    // Act
    const result = await processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);
    const metadata = await sharp(result.content).metadata();

    // Assert
    expect(metadata).toMatchObject({ width: 450, height: 900 });
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
  });

  it('rejects image bytes declared as a different image format', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const png = await createImageMediaFixture();
    const media = new Media(null, 'image/jpeg', png.content);

    // Act
    const result = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    await expect(result).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  });

  it('rejects corrupt content even when its signature matches', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const png = await createImageMediaFixture();
    const media = new Media(null, 'image/png', png.content.subarray(0, 64));

    // Act
    const result = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    await expect(result).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  });

  it.each([0, 5 * 1024 * 1024 + 1])('rejects uploads of %i bytes', async (size) => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = new Media(null, 'image/png', Buffer.alloc(size));

    // Act
    const result = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    await expect(result).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  });

  it('rejects compressed images above the decoded pixel limit', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ width: 5001, height: 5000 });

    // Act
    const result = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    await expect(result).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  });

  it('rejects animated WebP instead of silently publishing its first frame', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ format: 'webp', animated: true });

    // Act
    const result = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    await expect(result).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  });

  it('rejects PNG animation control chunks before the single-frame decoder runs', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const png = await createImageMediaFixture();
    const animationChunk = Buffer.from([0, 0, 0, 8, 97, 99, 84, 76, 0, 0, 0, 2, 0, 0, 0, 0, 243, 141, 147, 112]);
    const media = new Media(
      null,
      'image/png',
      Buffer.concat([png.content.subarray(0, 33), animationChunk, png.content.subarray(33)]),
    );

    // Act
    const result = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    await expect(result).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  });

  it('rejects images exceeding the output budget at the minimum quality', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ width: 1600, height: 900, noisy: true });

    // Act
    const result = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    await expect(result).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  }, 30000);

  it('waits for decoder capacity without consuming a native delivery retry', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor({ ...CONFIG, concurrency: 1 }, new MediaOutputPolicy());
    const media = await createImageMediaFixture();

    // Act
    const first = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);
    const second = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);
    const results = await Promise.all([first, second]);

    // Assert
    expect(results.map((result) => result.mimeType)).toEqual(['image/webp', 'image/webp']);
  });

  it('cancels work waiting for capacity before decoding it', async () => {
    // Arrange - invalid bytes would fail signature validation if decoding began.
    const processor = new SharpFfmpegMediaProcessor({ ...CONFIG, concurrency: 1 }, new MediaOutputPolicy());
    const first = processor.process(
      new QuestionMediaPolicy().profile,
      await createImageMediaFixture(),
      new AbortController().signal,
    );
    const controller = new AbortController();
    const stopped = new Error('queued work stopped');
    // Act
    const waiting = processor.process(
      new QuestionMediaPolicy().profile,
      new Media(null, 'image/png', Buffer.from('invalid')),
      controller.signal,
    );
    controller.abort(stopped);
    // Assert
    await expect(waiting).rejects.toBe(stopped);
    await expect(first).resolves.toMatchObject({ mimeType: 'image/webp' });
  });

  it('enforces the overall processing deadline', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor({ ...CONFIG, timeoutMs: 1 }, new MediaOutputPolicy());
    const media = await createImageMediaFixture();

    // Act
    const result = processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal);

    // Assert
    await expect(result).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  });
  it('retains the original dimensions of theme images while removing metadata', async () => {
    // Arrange - theme artwork must not inherit the question image downscaling rule.
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ width: 1800, height: 1000, format: 'jpeg', orientation: 6 });
    // Act
    const output = await processor.process(new ThemeMediaPolicy().profile, media, new AbortController().signal);
    // Assert
    const metadata = await sharp(output.content).metadata();
    expect(metadata).toMatchObject({ width: 1000, height: 1800, format: 'webp' });
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
  });
  it('applies the stricter theme pixel limit in the isolated decoder', async () => {
    // Arrange
    const processor = new SharpFfmpegMediaProcessor(CONFIG, new MediaOutputPolicy());
    const media = await createImageMediaFixture({ width: 4001, height: 4000 });
    // Act + Assert
    await expect(
      processor.process(new ThemeMediaPolicy().profile, media, new AbortController().signal),
    ).rejects.toThrow(MediaErrorCode.INVALID_MEDIA);
  });
  it('propagates shutdown cancellation and releases its concurrency slot', async () => {
    // Arrange - cancellation is independent of the decoder resource deadline.
    const processor = new SharpFfmpegMediaProcessor({ ...CONFIG, concurrency: 1 }, new MediaOutputPolicy());
    const media = await createImageMediaFixture();
    const controller = new AbortController();
    const stopped = new Error('worker stopped');
    // Act
    const output = processor.process(new QuestionMediaPolicy().profile, media, controller.signal);
    controller.abort(stopped);
    // Assert
    await expect(output).rejects.toBe(stopped);
    await expect(
      processor.process(new QuestionMediaPolicy().profile, media, new AbortController().signal),
    ).resolves.toMatchObject({ mimeType: 'image/webp' });
  });
});
