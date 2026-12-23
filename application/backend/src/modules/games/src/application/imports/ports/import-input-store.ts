import type { ImportInput } from '../../../domain/imports/entities/import-submission.js';
import type { PlayableContentImportSource } from '../../types/shared/services/playable-content-import/import-source.js';

export interface ImportUploadSource {
  readonly fileName: string;
  readChunks(): AsyncIterable<Uint8Array>;
}
export abstract class ImportInputStore {
  abstract stage(source: ImportUploadSource): Promise<ImportInput>;
  abstract open(input: ImportInput, fileName: string, signal?: AbortSignal): Promise<PlayableContentImportSource>;
}
