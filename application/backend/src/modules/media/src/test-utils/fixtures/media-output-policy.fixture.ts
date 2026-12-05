import { FileReference } from '@pleey/backend-file-storage/contracts';
import type { MediaEncodingProfile } from '../../domain/processing/media-encoding-profile.js';
import type { MediaProcessingOutput } from '../../domain/processing/media-processing-submission.js';

export class MediaOutputPolicyFixture {
  readonly profile: MediaEncodingProfile = {
    maximumInputBytes: 1024,
    acceptedMimeTypes: ['image/png'],
    image: { maximumPixels: 64, maximumBytes: 128, resize: null, qualities: [80] },
    video: null,
    audio: null,
  };
  output(overrides: Partial<MediaProcessingOutput> = {}): MediaProcessingOutput {
    return {
      reference: new FileReference('staging/00000000-0000-7000-8000-000000000001'),
      sha256: 'a'.repeat(64),
      size: 128,
      contentType: 'image/webp',
      width: 8,
      height: 8,
      durationSeconds: null,
      ...overrides,
    };
  }
}
