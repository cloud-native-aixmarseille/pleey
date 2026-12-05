import type { Media } from '../../domain/entities/media.js';
import type { MediaEncodingProfile } from '../../domain/processing/media-encoding-profile.js';
import type { ProcessedMedia } from '../../domain/processing/processed-media.js';

export abstract class MediaSubmissionProcessor {
  abstract process(profile: MediaEncodingProfile, input: Media, signal: AbortSignal): Promise<ProcessedMedia>;
}
