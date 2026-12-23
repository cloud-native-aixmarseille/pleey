import { Inject, Injectable } from '@nestjs/common';
import { ImportUploadSource } from '@pleey/backend-games/application';
import { PlayableContentImportInvalidFileError } from '@pleey/backend-games/domain';
import { type GraphqlUploadFile, GraphqlUploadReader } from '../../../../shared/graphql/graphql-upload-reader.js';
import {
  DEFAULT_PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES,
  PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN,
} from './playable-content-upload.constants.js';

@Injectable()
export class PlayableContentUploadReader {
  constructor(
    @Inject(GraphqlUploadReader) private readonly uploads: GraphqlUploadReader,
    @Inject(PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN)
    private readonly maxFileSizeBytes: number = DEFAULT_PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES,
  ) {}

  async read(upload: Promise<GraphqlUploadFile>): Promise<ImportUploadSource> {
    const source = await this.uploads.read(upload, {
      maxFileSizeBytes: this.maxFileSizeBytes,
      invalidFile: (failure) => new PlayableContentImportInvalidFileError({ ...failure }),
    });
    return { fileName: source.fileName, readChunks: () => source.readChunks() };
  }
}
