import { Buffer } from 'node:buffer';
import { Inject, Injectable } from '@nestjs/common';
import { QUIZ_ERROR_DEFINITIONS } from '@pleey/backend-games/domain';
import { type MediaUploadSource } from '@pleey/backend-media/application';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { QuizErrorCode } from '@pleey/domain/errors';
import { type GraphqlUploadFile, GraphqlUploadReader } from '../../../../shared/graphql/graphql-upload-reader.js';

@Injectable()
export class QuizQuestionMediaUploadReader {
  constructor(@Inject(GraphqlUploadReader) private readonly uploads: GraphqlUploadReader) {}

  sourceOptional(upload?: Promise<GraphqlUploadFile> | GraphqlUploadFile | null): MediaUploadSource | undefined {
    if (upload == null) {
      return undefined;
    }

    let pendingSource: ReturnType<GraphqlUploadReader['read']> | undefined;
    return {
      open: async (maxFileSizeBytes) => {
        pendingSource ??= this.uploads.read(upload, {
          maxFileSizeBytes,
          stringEncoding: 'latin1',
          invalidFile: (failure) =>
            createDomainError(QUIZ_ERROR_DEFINITIONS[QuizErrorCode.INVALID_QUESTION_MEDIA], {
              ...failure,
              reason: failure.reason === 'fileTooLarge' ? 'uploadTooLarge' : failure.reason,
            }),
        });
        const source = await pendingSource;
        return {
          fileName: source.fileName,
          mimeType: source.mimeType,
          readContent: async () => {
            const chunks: Buffer[] = [];
            for await (const chunk of source.readChunks()) {
              chunks.push(chunk);
            }
            return Buffer.concat(chunks);
          },
        };
      },
    };
  }
}
