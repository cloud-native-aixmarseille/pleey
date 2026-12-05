import type { MediaProcessingPurpose } from '@pleey/domain/media';
import type { Media } from '../../domain/entities/media.js';
import type { ProcessedMedia } from '../../domain/processing/processed-media.js';

export abstract class MediaSubmissionProcessor {
  abstract process(purpose: MediaProcessingPurpose, input: Media, signal: AbortSignal): Promise<ProcessedMedia>;
}
