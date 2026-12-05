import type { FileReference } from '@pleey/backend-file-storage/contracts';
import type { Media } from '../../domain/entities/media.js';
import type {
  MediaProcessingInput,
  MediaProcessingOutput,
} from '../../domain/processing/media-processing-submission.js';
import type { ProcessedMedia } from '../../domain/processing/processed-media.js';

export interface MediaProcessingUploadSource {
  open(
    maximumBytes: number,
  ): Promise<{ readonly fileName: string; readonly mimeType: string; readChunks(): AsyncIterable<Uint8Array> }>;
}
export abstract class MediaProcessingFiles {
  abstract stage(
    source: AsyncIterable<Uint8Array>,
    mimeType: string,
    maximumBytes: number,
  ): Promise<MediaProcessingInput>;
  abstract read(input: MediaProcessingInput, maximumBytes: number, signal: AbortSignal): Promise<Media>;
  abstract prepareOutput(
    output: ProcessedMedia,
    signal: AbortSignal,
    maximumBytes: number,
  ): Promise<MediaProcessingOutput>;
  abstract discard(reference: FileReference): Promise<void>;
}
