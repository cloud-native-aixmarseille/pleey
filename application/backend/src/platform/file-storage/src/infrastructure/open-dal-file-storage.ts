import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import type { Operator, PresignedRequest, Writer } from 'opendal';
import {
  type FileMetadata,
  type FileReadGrant,
  FileReadOperation,
  type FileReadOptions,
  FileStorage,
  type FileWriteOptions,
  type StoredFile,
} from '../contracts/file-storage.js';
import { FileStorageError, FileStorageErrorCode } from '../contracts/file-storage-error.js';
import { FileReference } from '../contracts/value-objects/file-reference.js';

const READ_CHUNK_BYTES = 1024 * 1024;
const WRITE_CHUNK_BYTES = 8 * 1024 * 1024;

export class OpenDalFileStorage extends FileStorage {
  constructor(
    private readonly operator: Operator,
    private readonly signer: Operator | null,
    private readonly deliveryOrigin: string | null,
    private readonly filesystemRoot: string | null = null,
  ) {
    super();
  }

  async create(
    reference: FileReference,
    source: AsyncIterable<Uint8Array>,
    options: FileWriteOptions,
  ): Promise<StoredFile> {
    if (
      !Number.isSafeInteger(options.maximumBytes) ||
      options.maximumBytes < 1 ||
      !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(options.contentType)
    ) {
      throw new TypeError('Invalid file write bounds or content type');
    }
    let size = 0;
    let writer: Writer | undefined;
    let closed = false;
    const digest = createHash('sha256');
    try {
      this.assertNotAborted(options.signal);
      writer = await this.operator.writer(reference.value, {
        ifNotExists: true,
        concurrent: 1,
        chunk: BigInt(WRITE_CHUNK_BYTES),
        contentType: options.contentType,
        cacheControl: 'private, no-store',
        contentDisposition: 'inline',
      });
      for await (const chunk of Readable.from(source, { signal: options.signal, highWaterMark: 1 })) {
        this.assertNotAborted(options.signal);
        size += chunk.byteLength;
        if (size > options.maximumBytes) throw new FileStorageError(FileStorageErrorCode.LIMIT_EXCEEDED);
        digest.update(chunk);
        // Bound each native write even when an upstream source supplies a large buffer.
        for (let offset = 0; offset < chunk.byteLength; offset += WRITE_CHUNK_BYTES) {
          this.assertNotAborted(options.signal);
          await writer.write(
            Buffer.from(
              chunk.buffer,
              chunk.byteOffset + offset,
              Math.min(WRITE_CHUNK_BYTES, chunk.byteLength - offset),
            ),
          );
        }
      }
      this.assertNotAborted(options.signal);
      await writer.close();
      closed = true;
      await this.synchronizeDirectories(reference);
      this.assertNotAborted(options.signal);
      const metadata = await this.stat(reference);
      if (!metadata || metadata.size !== size) throw new FileStorageError(FileStorageErrorCode.INTEGRITY);
      return { ...metadata, contentType: options.contentType, sha256: digest.digest('hex') };
    } catch (error) {
      const failure = options.signal?.aborted
        ? new FileStorageError(FileStorageErrorCode.ABORTED)
        : this.failure(error);
      if (writer && failure.code !== FileStorageErrorCode.CONFLICT) {
        // The binding exposes close, not abort. Finish the private incomplete object to release
        // native resources, then remove it. Conditional close must succeed before deleting.
        // A crash/failed close remains the responsibility of durable staging/provider cleanup.
        try {
          if (!closed) await writer.close();
          await this.operator.delete(reference.value);
        } catch {
          /* The staging record remains retryable; never delete after an uncertain close. */
        }
      }
      throw failure;
    }
  }

  async stat(reference: FileReference): Promise<FileMetadata | null> {
    try {
      const metadata = await this.operator.stat(reference.value);
      const size = Number(metadata.contentLength);
      if (!metadata.isFile() || metadata.contentLength === null || !Number.isSafeInteger(size) || size < 0) {
        throw new FileStorageError(FileStorageErrorCode.INTEGRITY);
      }
      return { reference, size, contentType: metadata.contentType };
    } catch (error) {
      const failure = this.failure(error);
      if (failure.code === FileStorageErrorCode.NOT_FOUND) return null;
      throw failure;
    }
  }

  async *read(reference: FileReference, options: FileReadOptions = {}): AsyncIterable<Uint8Array> {
    try {
      this.assertNotAborted(options.signal);
      const offset = options.range?.offset ?? 0;
      const length = options.range?.length;
      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        (length !== undefined &&
          (!Number.isSafeInteger(length) || length < 1 || !Number.isSafeInteger(offset + length)))
      ) {
        throw new TypeError('Invalid file range');
      }
      const metadata = await this.stat(reference);
      if (!metadata) throw new FileStorageError(FileStorageErrorCode.NOT_FOUND);
      let remaining = Math.min(length ?? metadata.size, Math.max(0, metadata.size - offset));
      let position = offset;
      // Native Reader has no close/abort and retains its file descriptor until GC after early
      // cancellation. Bounded range operations release their handles before returning each chunk.
      while (remaining > 0) {
        this.assertNotAborted(options.signal);
        const requested = Math.min(remaining, READ_CHUNK_BYTES);
        const chunk = await this.operator.read(reference.value, { offset: BigInt(position), size: BigInt(requested) });
        this.assertNotAborted(options.signal);
        if (chunk.byteLength !== requested) throw new FileStorageError(FileStorageErrorCode.INTEGRITY);
        position += chunk.byteLength;
        remaining -= chunk.byteLength;
        yield chunk;
      }
    } catch (error) {
      throw this.failure(error);
    }
  }

  async delete(reference: FileReference): Promise<void> {
    try {
      await this.operator.delete(reference.value);
    } catch (error) {
      throw this.failure(error);
    }
  }

  async grant(
    reference: FileReference,
    operation: FileReadOperation,
    lifetimeSeconds: number,
  ): Promise<FileReadGrant | null> {
    if (!Number.isInteger(lifetimeSeconds) || lifetimeSeconds < 1 || lifetimeSeconds > 900) {
      throw new TypeError('Invalid file grant lifetime');
    }
    if (!this.signer) return null;
    try {
      const request =
        operation === FileReadOperation.CONTENT
          ? await this.signer.presignRead(reference.value, lifetimeSeconds)
          : await this.signer.presignStat(reference.value, lifetimeSeconds);
      this.assertSafeGrant(request);
      return { url: request.url, expiresAt: new Date(Date.now() + lifetimeSeconds * 1000).toISOString() };
    } catch (error) {
      throw this.failure(error);
    }
  }

  private assertSafeGrant(request: PresignedRequest): void {
    const url = new URL(request.url);
    if (
      url.origin !== this.deliveryOrigin ||
      url.username ||
      url.password ||
      url.hash ||
      Object.keys(request.headers).some((key) => key.toLowerCase() !== 'host')
    ) {
      throw new FileStorageError(FileStorageErrorCode.UNSAFE_DELIVERY);
    }
  }

  private assertNotAborted(signal?: AbortSignal): void {
    if (signal?.aborted) throw new FileStorageError(FileStorageErrorCode.ABORTED);
  }

  private async synchronizeDirectories(reference: FileReference): Promise<void> {
    if (!this.filesystemRoot) return;
    // OpenDAL syncs the file on close. Persist each newly created directory entry too,
    // before PostgreSQL can accept a receipt referring to this immutable file.
    let directory = dirname(join(this.filesystemRoot, reference.value));
    while (true) {
      const handle = await open(directory, 'r');
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (directory === this.filesystemRoot) return;
      directory = dirname(directory);
    }
  }

  private failure(error: unknown): FileStorageError {
    if (error instanceof FileStorageError) return error;
    // The binding currently exposes GenericFailure, with the native kind at the message prefix.
    const message = error instanceof Error ? error.message : '';
    if (/^NotFound \(/.test(message)) return new FileStorageError(FileStorageErrorCode.NOT_FOUND);
    if (/^(AlreadyExists|ConditionNotMatch) \(/.test(message))
      return new FileStorageError(FileStorageErrorCode.CONFLICT);
    return new FileStorageError(FileStorageErrorCode.UNAVAILABLE);
  }
}
