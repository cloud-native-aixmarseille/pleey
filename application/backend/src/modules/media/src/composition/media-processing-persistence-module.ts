import { type DynamicModule, Module, type ModuleMetadata, type Type } from '@nestjs/common';
import { MediaProcessingFiles } from '../application/processing/media-processing-files.js';
import { MediaProcessingStore } from '../application/processing/media-processing-store.js';
import { MediaProcessingSubmissionIdentifier } from '../application/processing/media-processing-submission-identifier.js';
import { MediaOutputPolicy } from '../domain/processing/media-output-policy.js';
import { MediaProcessingPolicy } from '../domain/processing/media-processing-policy.js';
import { DrizzleMediaAssetLifecycle } from '../infrastructure/drizzle-media-asset-lifecycle.js';
import {
  type MediaAssetReferenceReader,
  MediaAssetReferenceReaders,
  MediaAssetReferences,
} from '../infrastructure/media-asset-references.js';
import { DrizzleMediaProcessingSubmissions } from '../infrastructure/processing/drizzle-media-processing-submissions.js';
import {
  type MediaPublication,
  MediaPublications,
  MediaPublicationsProvider,
} from '../infrastructure/processing/media-publication.js';
import { StoredMediaProcessingFiles } from '../infrastructure/processing/stored-media-processing-files.js';

@Module({})
export class MediaProcessingPersistenceModule {
  static register(
    imports: ModuleMetadata['imports'],
    publications: readonly Type<MediaPublication>[],
    references: readonly Type<MediaAssetReferenceReader>[],
  ): DynamicModule {
    return {
      module: MediaProcessingPersistenceModule,
      imports,
      providers: [
        {
          provide: MediaPublicationsProvider,
          inject: [...publications],
          useFactory: (...owners: MediaPublication[]) => owners,
        },
        {
          provide: MediaAssetReferenceReaders,
          inject: [...references],
          useFactory: (...owners: MediaAssetReferenceReader[]) => owners,
        },
        MediaPublications,
        MediaAssetReferences,
        MediaProcessingPolicy,
        MediaOutputPolicy,
        MediaProcessingSubmissionIdentifier,
        DrizzleMediaAssetLifecycle,
        DrizzleMediaProcessingSubmissions,
        { provide: MediaProcessingStore, useExisting: DrizzleMediaProcessingSubmissions },
        StoredMediaProcessingFiles,
        { provide: MediaProcessingFiles, useExisting: StoredMediaProcessingFiles },
      ],
      exports: [
        MediaAssetReferences,
        DrizzleMediaAssetLifecycle,
        MediaOutputPolicy,
        MediaProcessingPolicy,
        MediaProcessingSubmissionIdentifier,
        MediaProcessingStore,
        MediaProcessingFiles,
      ],
    };
  }
}
