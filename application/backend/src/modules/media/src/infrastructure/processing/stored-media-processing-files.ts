import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  FileReference,
  FileStorage,
  FileStorageError,
  FileStorageErrorCode,
} from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { MediaProcessingFiles } from '../../application/processing/media-processing-files.js';
import { Media } from '../../domain/entities/media.js';
import type {
  MediaProcessingInput,
  MediaProcessingOutput,
} from '../../domain/processing/media-processing-submission.js';
import type { ProcessedMedia } from '../../domain/processing/processed-media.js';

@Injectable()
export class StoredMediaProcessingFiles extends MediaProcessingFiles {
  constructor(
    private readonly staging: DrizzleFileStaging,
    @Inject(FileStorage) private readonly storage: FileStorage,
  ) {
    super();
  }
  async stage(
    source: AsyncIterable<Uint8Array>,
    mimeType: string,
    maximumBytes: number,
  ): Promise<MediaProcessingInput> {
    const stored = await this.staging.upload(source, { contentType: mimeType, maximumBytes });
    return { ...stored, contentType: mimeType };
  }
  async read(input: MediaProcessingInput, maximumBytes: number, signal: AbortSignal): Promise<Media> {
    if (input.size < 1 || input.size > maximumBytes) throw new FileStorageError(FileStorageErrorCode.INTEGRITY);
    const chunks: Buffer[] = [];
    const digest = createHash('sha256');
    let size = 0;
    for await (const chunk of this.storage.read(input.reference, { signal })) {
      size += chunk.byteLength;
      if (size > input.size) throw new FileStorageError(FileStorageErrorCode.INTEGRITY);
      digest.update(chunk);
      chunks.push(Buffer.from(chunk));
    }
    if (size !== input.size || digest.digest('hex') !== input.sha256)
      throw new FileStorageError(FileStorageErrorCode.INTEGRITY);
    return new Media(null, input.contentType, Buffer.concat(chunks, size));
  }
  async prepareOutput(
    output: ProcessedMedia,
    signal: AbortSignal,
    maximumBytes: number,
  ): Promise<MediaProcessingOutput> {
    const stored = await this.staging.upload(
      (async function* () {
        yield output.content;
      })(),
      {
        contentType: output.mimeType,
        maximumBytes,
        signal,
      },
    );
    return {
      ...stored,
      contentType: output.mimeType,
      width: output.width,
      height: output.height,
      durationSeconds: output.durationSeconds,
    };
  }
  discard(reference: FileReference): Promise<void> {
    return this.staging.discardUnretained(reference);
  }
}
