import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { MediaProcessingFiles } from '../application/processing/media-processing-files.js';
import { MediaProcessingStore } from '../application/processing/media-processing-store.js';
import { MediaProcessingSubmissionIdentifier } from '../application/processing/media-processing-submission-identifier.js';
import { MediaOutputPolicy } from '../domain/processing/media-output-policy.js';
import { MediaProcessingPolicy } from '../domain/processing/media-processing-policy.js';
import { DrizzleMediaAssetLifecycle } from '../infrastructure/drizzle-media-asset-lifecycle.js';
import { DrizzleMediaProcessingSubmissions } from '../infrastructure/processing/drizzle-media-processing-submissions.js';
import { StoredMediaProcessingFiles } from '../infrastructure/processing/stored-media-processing-files.js';

@Module({})
export class MediaProcessingPersistenceModule {
  static register(imports: ModuleMetadata['imports']): DynamicModule {
    return {
      module: MediaProcessingPersistenceModule,
      imports,
      providers: [
        MediaProcessingPolicy,
        MediaOutputPolicy,
        MediaProcessingSubmissionIdentifier,
        DrizzleMediaAssetLifecycle,
        DrizzleMediaProcessingSubmissions,
        { provide: MediaProcessingStore, useExisting: DrizzleMediaProcessingSubmissions },
        StoredMediaProcessingFiles,
        { provide: MediaProcessingFiles, useExisting: StoredMediaProcessingFiles },
      ],
      exports: [MediaProcessingPolicy, MediaProcessingSubmissionIdentifier, MediaProcessingStore, MediaProcessingFiles],
    };
  }
}
