import { stagedFiles } from '@pleey/backend-database/schema';
import { describe, expect, it, vi } from 'vitest';
import { FileStorageError, FileStorageErrorCode } from '../contracts/file-storage-error.js';
import { FileReference } from '../contracts/value-objects/file-reference.js';
import { FileStagingFixture } from '../test-utils/file-staging.fixture.js';

describe('DrizzleFileStaging', () => {
  it('protects accepted input, rolls back retention with acceptance, and only cleans expired unaccepted files', async ({
    onTestFinished,
  }) => {
    // Arrange + Act + Assert
    const fixture = await FileStagingFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const retained = await fixture.upload();
    const rollback = await fixture.upload();
    await fixture.database.transaction((transaction) => fixture.staging.retain(transaction, retained));
    await expect(
      fixture.database.transaction(async (transaction) => {
        await fixture.staging.retain(transaction, rollback);
        throw new Error('injected acceptance rollback');
      }),
    ).rejects.toThrow('injected acceptance rollback');
    await fixture.expire(rollback);

    expect(await fixture.staging.cleanup()).toBe(1);
    expect(await fixture.files.storage.stat(retained.reference)).toMatchObject({ size: retained.size });
    expect(await fixture.files.storage.stat(rollback.reference)).toBeNull();
    await fixture.database.transaction((transaction) => fixture.staging.release(transaction, retained.reference));
    expect(await fixture.staging.cleanup()).toBe(0);
    await fixture.expire(retained);
    expect(await fixture.staging.cleanup()).toBe(1);
  });

  it('retains a failed deletion claim for retry and prevents that object becoming accepted work', async ({
    onTestFinished,
  }) => {
    // Arrange + Act + Assert
    const fixture = await FileStagingFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const file = await fixture.upload();
    const independent = await fixture.upload();
    await fixture.expire(file);
    await fixture.expire(independent);
    const deletion = vi
      .spyOn(fixture.files.storage, 'delete')
      .mockRejectedValueOnce(new FileStorageError(FileStorageErrorCode.UNAVAILABLE));
    onTestFinished(() => deletion.mockRestore());

    await expect(fixture.staging.cleanup()).rejects.toThrow(FileStorageErrorCode.UNAVAILABLE);
    expect(await fixture.files.storage.stat(independent.reference)).toBeNull();
    await expect(
      fixture.database.transaction((transaction) => fixture.staging.retain(transaction, file)),
    ).rejects.toThrow(FileStorageErrorCode.CONFLICT);
    expect(await fixture.staging.cleanup()).toBe(1);
    expect(await fixture.files.storage.stat(file.reference)).toBeNull();
  });

  it('rotates a full batch of failures behind the next expired file', async ({ onTestFinished }) => {
    // Arrange
    const fixture = await FileStagingFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const next = await fixture.upload();
    await fixture.expire(next);
    await fixture.database.insert(stagedFiles).values(
      Array.from({ length: 50 }, (_, index) => ({
        reference: `blocked/${index}`,
        contentType: 'text/plain',
        expiresAt: new Date(0),
      })),
    );
    const remove = fixture.files.storage.delete.bind(fixture.files.storage);
    const deletion = vi.spyOn(fixture.files.storage, 'delete').mockImplementation(async (reference) => {
      if (reference.value.startsWith('blocked/')) throw new FileStorageError(FileStorageErrorCode.UNAVAILABLE);
      await remove(reference);
    });
    onTestFinished(() => deletion.mockRestore());

    // Act + Assert
    const firstSweep = fixture.staging.cleanup();
    await expect(firstSweep).rejects.toThrow(FileStorageErrorCode.UNAVAILABLE);
    expect(await fixture.files.storage.stat(next.reference)).not.toBeNull();
    const nextSweep = fixture.staging.cleanup();
    await expect(nextSweep).rejects.toThrow(FileStorageErrorCode.UNAVAILABLE);
    expect(await fixture.files.storage.stat(next.reference)).toBeNull();
  });

  it('reclaims a late upload after cleanup has already deleted its staging key', async ({ onTestFinished }) => {
    // Arrange - force the cleanup/publication race without wall-clock sleeps.
    const fixture = await FileStagingFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const upload = fixture.staging.upload(
      (async function* () {
        started.resolve();
        await resume.promise;
        yield Buffer.from('late');
      })(),
      { maximumBytes: 100, contentType: 'text/plain' },
    );
    const rejected = expect(upload).rejects.toThrow(FileStorageErrorCode.CONFLICT);
    try {
      await started.promise;
      await fixture.database.update(stagedFiles).set({ expiresAt: new Date(0) });
      await fixture.staging.cleanup();
    } finally {
      resume.resolve();
    }
    // Act + Assert
    await rejected;
    expect(await fixture.staging.cleanup()).toBe(1);
    const [row] = await fixture.database.select().from(stagedFiles);
    expect(await fixture.files.storage.stat(new FileReference(row.reference))).toBeNull();
  });
  it('does not acknowledge an old deletion after a late upload creates a new cleanup claim', async ({
    onTestFinished,
  }) => {
    // Arrange - pause deletion between the storage response and its database acknowledgement.
    const fixture = await FileStagingFixture.open(process.env.PLEEY_TEST_DATABASE_URL);
    onTestFinished(() => fixture.close());
    const started = Promise.withResolvers<void>();
    const resumeUpload = Promise.withResolvers<void>();
    const removed = Promise.withResolvers<void>();
    const acknowledgeDeletion = Promise.withResolvers<void>();
    const remove = fixture.files.storage.delete.bind(fixture.files.storage);
    const deletion = vi.spyOn(fixture.files.storage, 'delete').mockImplementationOnce(async (reference) => {
      await remove(reference);
      removed.resolve();
      await acknowledgeDeletion.promise;
    });
    onTestFinished(() => deletion.mockRestore());
    const upload = fixture.staging.upload(
      (async function* () {
        started.resolve();
        await resumeUpload.promise;
        yield Buffer.from('late');
      })(),
      { maximumBytes: 100, contentType: 'text/plain' },
    );
    const rejected = expect(upload).rejects.toThrow(FileStorageErrorCode.CONFLICT);
    await started.promise;
    await fixture.database.update(stagedFiles).set({ expiresAt: new Date(0) });
    const cleanup = fixture.staging.cleanup();
    // Act - hold the old acknowledgement while upload rejection invalidates its claim.
    try {
      await removed.promise;
      resumeUpload.resolve();
      await rejected;
    } finally {
      resumeUpload.resolve();
      acknowledgeDeletion.resolve();
    }
    await cleanup;
    // Assert - the late object is still eligible for deletion, rather than marked already deleted.
    expect(await fixture.staging.cleanup()).toBe(1);
    const [row] = await fixture.database.select().from(stagedFiles);
    expect(await fixture.files.storage.stat(new FileReference(row.reference))).toBeNull();
  });
});
