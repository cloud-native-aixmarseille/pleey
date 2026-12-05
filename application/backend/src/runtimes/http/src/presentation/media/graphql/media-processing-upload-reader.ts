import { Injectable } from '@nestjs/common';
import type { MediaProcessingUploadSource } from '@pleey/backend-media/application';
import { MediaProcessingError } from '@pleey/backend-media/contracts';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { type GraphqlUploadFile, GraphqlUploadReader } from '../../shared/graphql/graphql-upload-reader.js';

@Injectable()
export class MediaProcessingUploadReader {
  constructor(private readonly uploads: GraphqlUploadReader) {}
  source(file: Promise<GraphqlUploadFile>): MediaProcessingUploadSource {
    return {
      open: async (maximumBytes) => {
        const input = await this.uploads.read(file, {
          maxFileSizeBytes: maximumBytes,
          stringEncoding: 'latin1',
          invalidFile: () => new MediaProcessingError(MediaProcessingErrorCode.INVALID_INPUT),
        });
        return { fileName: input.fileName, mimeType: input.mimeType, readChunks: () => input.readChunks() };
      },
    };
  }
}
