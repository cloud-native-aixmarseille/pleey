import { Inject, Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import { FileStagingState, stagedFiles } from '@pleey/backend-database/schema';
import { and, eq, inArray, lte, ne, or } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { FileStorage, type FileWriteOptions, type StoredFile } from '../contracts/file-storage.js';
import { FileStorageError, FileStorageErrorCode } from '../contracts/file-storage-error.js';
import { FileReference } from '../contracts/value-objects/file-reference.js';

const UNACCEPTED_RETENTION_MS = 60 * 60 * 1000;
const TERMINAL_RETENTION_MS = 24 * 60 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 50;
const UPLOAD_TIMEOUT_MS = 5 * 60 * 1000;

/** Owns technical staging only. Business adapters retain/release inputs in their native transaction. */
@Injectable()
export class DrizzleFileStaging {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(FileStorage) private readonly storage: FileStorage,
  ) {}

  async upload(source: AsyncIterable<Uint8Array>, options: FileWriteOptions): Promise<StoredFile> {
    const reference = new FileReference(`staging/${uuidv7()}`);
    await this.database.insert(stagedFiles).values({
      reference: reference.value,
      contentType: options.contentType,
      expiresAt: new Date(Date.now() + UNACCEPTED_RETENTION_MS),
    });
    try {
      const deadline = AbortSignal.timeout(UPLOAD_TIMEOUT_MS);
      const file = await this.storage.create(reference, source, {
        ...options,
        signal: options.signal ? AbortSignal.any([options.signal, deadline]) : deadline,
      });
      const [completed] = await this.database
        .update(stagedFiles)
        .set({ size: file.size, sha256: file.sha256 })
        .where(and(eq(stagedFiles.reference, reference.value), eq(stagedFiles.state, FileStagingState.STAGING)))
        .returning({ reference: stagedFiles.reference });
      if (!completed) throw new FileStorageError(FileStorageErrorCode.CONFLICT);
      return file;
    } catch (error) {
      // A late upload must be reclaimed even if an earlier sweep already deleted its key.
      // Completion cannot retain the object once cleanup has claimed its staging record.
      try {
        await this.database
          .update(stagedFiles)
          .set({ state: FileStagingState.DELETING, cleanupToken: null, expiresAt: new Date() })
          .where(and(eq(stagedFiles.reference, reference.value), ne(stagedFiles.state, FileStagingState.RETAINED)));
      } catch {
        /* The original durable staging row remains eligible for a later sweep. */
      }
      throw error;
    }
  }

  async retain(transaction: DatabaseTransaction, file: StoredFile): Promise<void> {
    const [retained] = await transaction
      .update(stagedFiles)
      .set({ state: FileStagingState.RETAINED, expiresAt: null })
      .where(
        and(
          eq(stagedFiles.reference, file.reference.value),
          eq(stagedFiles.state, FileStagingState.STAGING),
          eq(stagedFiles.sha256, file.sha256),
          eq(stagedFiles.size, file.size),
        ),
      )
      .returning({ reference: stagedFiles.reference });
    if (!retained) throw new FileStorageError(FileStorageErrorCode.CONFLICT);
  }

  async release(transaction: DatabaseTransaction, reference: FileReference): Promise<void> {
    await transaction
      .update(stagedFiles)
      .set({ state: FileStagingState.STAGING, expiresAt: new Date(Date.now() + TERMINAL_RETENTION_MS) })
      .where(and(eq(stagedFiles.reference, reference.value), eq(stagedFiles.state, FileStagingState.RETAINED)));
  }

  async discardUnretained(reference: FileReference): Promise<void> {
    await this.database
      .update(stagedFiles)
      .set({ state: FileStagingState.DELETING, cleanupToken: null, expiresAt: new Date() })
      .where(and(eq(stagedFiles.reference, reference.value), eq(stagedFiles.state, FileStagingState.STAGING)));
  }

  async cleanup(signal?: AbortSignal): Promise<number> {
    signal?.throwIfAborted();
    const cleanupToken = uuidv7();
    const references = await this.database.transaction(async (transaction) => {
      const candidates = await transaction
        .select({ reference: stagedFiles.reference })
        .from(stagedFiles)
        .where(
          or(
            eq(stagedFiles.state, FileStagingState.DELETING),
            and(eq(stagedFiles.state, FileStagingState.STAGING), lte(stagedFiles.expiresAt, new Date())),
          ),
        )
        // Claimed rows rotate behind already expired inputs, even if a whole batch fails.
        .orderBy(stagedFiles.expiresAt, stagedFiles.reference)
        .limit(CLEANUP_BATCH_SIZE)
        .for('update', { skipLocked: true });
      if (!candidates.length) return [];
      const keys = candidates.map(({ reference }) => reference);
      await transaction
        .update(stagedFiles)
        .set({ state: FileStagingState.DELETING, cleanupToken, expiresAt: new Date() })
        .where(inArray(stagedFiles.reference, keys));
      return keys;
    });
    const failures: unknown[] = [];
    for (const reference of references) {
      signal?.throwIfAborted();
      try {
        await this.storage.delete(new FileReference(reference));
      } catch (error) {
        failures.push(error);
        continue;
      }
      await this.database
        .update(stagedFiles)
        .set({ state: FileStagingState.DELETED })
        .where(
          and(
            eq(stagedFiles.reference, reference),
            eq(stagedFiles.state, FileStagingState.DELETING),
            eq(stagedFiles.cleanupToken, cleanupToken),
          ),
        );
    }
    if (failures.length) throw failures[0];
    return references.length;
  }
}
