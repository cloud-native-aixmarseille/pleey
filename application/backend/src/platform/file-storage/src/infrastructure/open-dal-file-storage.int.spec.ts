import { createHash } from 'node:crypto';
import { chmod } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { FileReadOperation } from '../contracts/file-storage.js';
import { FileStorageErrorCode } from '../contracts/file-storage-error.js';
import { FileReference } from '../contracts/value-objects/file-reference.js';
import { FileStorageFixture } from '../test-utils/file-storage.fixture.js';

describe('OpenDalFileStorage', () => {
  it.skipIf(process.getuid?.() === 0)(
    'does not accept an input when its directory cannot be synchronized',
    async ({ onTestFinished }) => {
      // Arrange
      const fixture = await FileStorageFixture.create();
      onTestFinished(async () => {
        await chmod(fixture.directory, 0o700);
        await fixture.dispose();
      });
      // File creation can succeed with write/execute permission, but opening the parent
      // directory for synchronization requires read permission on the qualified Linux hosts.
      await chmod(fixture.directory, 0o300);

      // Act + Assert
      await expect(
        fixture.storage.create(fixture.reference, fixture.source(), {
          maximumBytes: 100,
          contentType: 'text/plain',
        }),
      ).rejects.toThrow(FileStorageErrorCode.UNAVAILABLE);
      expect(await fixture.storage.stat(fixture.reference)).toBeNull();
    },
  );

  it('creates verified immutable input and reads a byte range through the native filesystem adapter', async ({
    onTestFinished,
  }) => {
    // Arrange + Act + Assert
    const fixture = await FileStorageFixture.create();
    onTestFinished(() => fixture.dispose());

    const stored = await fixture.storage.create(fixture.reference, fixture.source(), {
      maximumBytes: 100,
      contentType: 'text/plain',
    });
    const range = await fixture.content(fixture.storage.read(stored.reference, { range: { offset: 2, length: 5 } }));

    expect(stored).toMatchObject({
      size: fixture.bytes.length,
      sha256: createHash('sha256').update(fixture.bytes).digest('hex'),
    });
    expect(range).toEqual(fixture.bytes.subarray(2, 7));
    expect(await fixture.storage.grant(stored.reference, FileReadOperation.CONTENT, 60)).toBeNull();
    await expect(
      fixture.storage.create(stored.reference, fixture.source(Buffer.from('replace')), {
        maximumBytes: 100,
        contentType: 'text/plain',
      }),
    ).rejects.toThrow(FileStorageErrorCode.CONFLICT);
    expect(await fixture.content(fixture.storage.read(stored.reference))).toEqual(fixture.bytes);
    await fixture.storage.delete(stored.reference);
    expect(await fixture.storage.stat(stored.reference)).toBeNull();
  });

  it('keeps an oversized upload private even after flushing a native chunk', async ({ onTestFinished }) => {
    // Arrange
    const fixture = await FileStorageFixture.create();
    onTestFinished(() => fixture.dispose());
    const chunk = Buffer.alloc(9 * 1024 * 1024);
    let visibleDuringWrite: boolean | undefined;
    async function* oversized() {
      yield chunk;
      yield fixture.bytes;
      // The input stream can prefetch one item while OpenDAL writes the previous one.
      visibleDuringWrite = (await fixture.storage.stat(fixture.reference)) !== null;
      yield fixture.bytes;
    }

    // Act + Assert
    await expect(
      fixture.storage.create(fixture.reference, oversized(), {
        maximumBytes: chunk.length + fixture.bytes.length,
        contentType: 'text/plain',
      }),
    ).rejects.toThrow(FileStorageErrorCode.LIMIT_EXCEEDED);
    expect(visibleDuringWrite).toBe(false);
    expect(await fixture.storage.stat(fixture.reference)).toBeNull();
  });

  it('rejects an already aborted write without creating a file', async ({ onTestFinished }) => {
    // Arrange
    const fixture = await FileStorageFixture.create();
    onTestFinished(() => fixture.dispose());

    // Act + Assert
    await expect(
      fixture.storage.create(fixture.reference, fixture.source(), {
        maximumBytes: 100,
        contentType: 'text/plain',
        signal: AbortSignal.abort(),
      }),
    ).rejects.toThrow(FileStorageErrorCode.ABORTED);
    expect(await fixture.storage.stat(fixture.reference)).toBeNull();
  });

  it('stops reading when the consumer aborts without exposing native path errors', async ({ onTestFinished }) => {
    // Arrange + Act + Assert
    const fixture = await FileStorageFixture.create();
    onTestFinished(() => fixture.dispose());
    await fixture.storage.create(fixture.reference, fixture.source(), { maximumBytes: 100, contentType: 'text/plain' });
    const controller = new AbortController();
    controller.abort();

    await expect(
      fixture.content(fixture.storage.read(fixture.reference, { signal: controller.signal })),
    ).rejects.toThrow(FileStorageErrorCode.ABORTED);
    await expect(fixture.content(fixture.storage.read(new FileReference('missing')))).rejects.toThrow(
      FileStorageErrorCode.NOT_FOUND,
    );
  });
});
