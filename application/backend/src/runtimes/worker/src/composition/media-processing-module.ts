import { type DynamicModule, Module } from '@nestjs/common';
import {
  DrizzleQuestionMediaPublication,
  DrizzleQuestionMediaReferences,
  QuestionMediaModule,
} from '@pleey/backend-games/persistence';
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
import { DrizzlePartyMediaReferences, PartyMediaReferencesModule } from '@pleey/backend-parties/persistence';
import {
  DrizzleThemeMediaPublication,
  DrizzleThemeMediaReferences,
  ThemeMediaAccess,
  ThemeMediaModule,
} from '@pleey/backend-themes/persistence';
import {
  DrizzleWorkspacePublicationAccess,
  WorkspacePublicationAccessModule,
} from '@pleey/backend-workspaces/persistence';
import { MediaDeliveryUrls } from '@pleey/domain/media';
import { MediaConcurrencyProvider, MediaConsumer } from '../infrastructure/media/media-consumer.js';
import { SharpFfmpegMediaProcessor } from '../infrastructure/media/sharp-ffmpeg-media-processor.js';

@Module({})
export class MediaProcessingModule {
  static register(configuration: MediaProcessingConfig): DynamicModule {
    return {
      module: MediaProcessingModule,
      imports: [
        MediaProcessingPersistenceModule.register(
          [
            QuestionMediaModule,
            ThemeMediaModule.register([WorkspacePublicationAccessModule], {
              provide: ThemeMediaAccess,
              useExisting: DrizzleWorkspacePublicationAccess,
            }),
            PartyMediaReferencesModule,
          ],
          [DrizzleQuestionMediaPublication, DrizzleThemeMediaPublication],
          [DrizzleQuestionMediaReferences, DrizzleThemeMediaReferences, DrizzlePartyMediaReferences],
        ),
      ],
      exports: [MediaProcessingPersistenceModule],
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
