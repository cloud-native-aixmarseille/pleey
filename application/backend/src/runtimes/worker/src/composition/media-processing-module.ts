import { type DynamicModule, Module } from '@nestjs/common';
import { SubmissionDeliveryRecovery } from '@pleey/backend-jobs/runtime';
import {
  FailMediaProcessingUseCase,
  MediaSubmissionProcessor,
  ProcessMediaUseCase,
} from '@pleey/backend-media/application';
import {
  MEDIA_PROCESSING_CONFIG,
  MediaDeliveryRecovery,
  type MediaProcessingConfig,
  MediaProcessingPersistenceModule,
} from '@pleey/backend-media/infrastructure';
import { WorkspaceMediaPermissionsModule } from '@pleey/backend-workspaces/infrastructure';
import { MediaDeliveryUrls } from '@pleey/domain/media';
import { MediaConcurrencyProvider, MediaConsumer } from '../infrastructure/media/media-consumer.js';
import { SharpFfmpegMediaProcessor } from '../infrastructure/media/sharp-ffmpeg-media-processor.js';

@Module({})
export class MediaProcessingModule {
  static register(configuration: MediaProcessingConfig): DynamicModule {
    return {
      module: MediaProcessingModule,
      imports: [MediaProcessingPersistenceModule.register([WorkspaceMediaPermissionsModule])],
      providers: [
        MediaDeliveryUrls,
        { provide: MEDIA_PROCESSING_CONFIG, useValue: configuration },
        { provide: MediaConcurrencyProvider, useValue: configuration.concurrency },
        SharpFfmpegMediaProcessor,
        { provide: MediaSubmissionProcessor, useExisting: SharpFfmpegMediaProcessor },
        ProcessMediaUseCase,
        FailMediaProcessingUseCase,
        SubmissionDeliveryRecovery,
        MediaDeliveryRecovery,
        MediaConsumer,
      ],
    };
  }
}
