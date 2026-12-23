import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { FileReference, FileStorage } from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { ImportInputStore, type ImportUploadSource } from '../../application/imports/ports/import-input-store.js';
import {
  IMPORT_PROCESSING_LIMITS,
  type ImportProcessingLimits,
} from '../../application/imports/ports/import-processing-limits.js';
import type { PlayableContentImportSource } from '../../application/types/shared/services/playable-content-import/import-source.js';
import type { ImportInput } from '../../domain/imports/entities/import-submission.js';
import { ImportSubmissionErrorCode } from '../../domain/imports/enums/import-submission-error-code.enum.js';
import { ImportSubmissionError } from '../../domain/imports/errors/import-submission.error.js';

@Injectable()
export class StoredImportInputs extends ImportInputStore {
  constructor(
    @Inject(FileStorage) private readonly storage: FileStorage,
    private readonly staging: DrizzleFileStaging,
    @Inject(IMPORT_PROCESSING_LIMITS) private readonly settings: ImportProcessingLimits,
  ) {
    super();
  }

  async stage(source: ImportUploadSource): Promise<ImportInput> {
    const stored = await this.staging.upload(source.readChunks(), {
      maximumBytes: this.settings.maximumBytes,
      contentType: 'application/octet-stream',
    });
    return {
      reference: stored.reference.value,
      size: stored.size,
      sha256: stored.sha256,
      contentType: 'application/octet-stream',
    };
  }

  async open(input: ImportInput, fileName: string, signal?: AbortSignal): Promise<PlayableContentImportSource> {
    if (input.size > this.settings.maximumBytes)
      throw new ImportSubmissionError(ImportSubmissionErrorCode.INVALID_INPUT);
    const digest = createHash('sha256');
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of this.storage.read(new FileReference(input.reference), { signal })) {
      size += chunk.byteLength;
      if (size > input.size) throw new ImportSubmissionError(ImportSubmissionErrorCode.INVALID_INPUT);
      digest.update(chunk);
      chunks.push(chunk);
    }
    if (size !== input.size || digest.digest('hex') !== input.sha256)
      throw new ImportSubmissionError(ImportSubmissionErrorCode.INVALID_INPUT);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    } catch {
      throw new ImportSubmissionError(ImportSubmissionErrorCode.INVALID_INPUT);
    }
    return {
      fileName,
      async readAll() {
        return text;
      },
      async *readLines() {
        for (const line of text.split('\n')) yield line.endsWith('\r') ? line.slice(0, -1) : line;
      },
    };
  }
}
