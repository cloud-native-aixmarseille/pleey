import { type DynamicModule, Module } from '@nestjs/common';
import { MediaMutationService } from '@pleey/backend-media/application';
import {
  MediaAccessIssuer,
  MediaAssetPublisher,
  MediaObjectStorage,
  MediaProcessor,
} from '@pleey/backend-media/domain';
import {
  DrizzleMediaAccessIssuer,
  DrizzleMediaAssetLifecycle,
  DrizzleMediaAssetPublisher,
  LegacyQuestionMediaMigrator,
  MEDIA_PROCESSING_CONFIG,
  MEDIA_STORAGE_CONFIG,
  S3MediaObjectStorage,
  SharpFfmpegMediaProcessor,
} from '@pleey/backend-media/infrastructure';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { Capability, CapabilityErrorCode } from '@pleey/domain/capabilities';
import type { AppRuntimeConfiguration } from '../../../configuration/app-runtime-configuration.token.js';

@Module({})
export class MediaModule {
  static register(configuration: AppRuntimeConfiguration): DynamicModule {
    const unavailable = async (): Promise<never> => {
      throw createDomainError(
        { code: CapabilityErrorCode.DISABLED, messageKey: 'shared.errors.capabilityDisabled' },
        { capability: 'media' },
      );
    };
    return {
      module: MediaModule,
      global: true,
      providers: [
        MediaMutationService,
        DrizzleMediaAssetLifecycle,
        ...(configuration.capabilities[Capability.MEDIA]
          ? [
              { provide: MEDIA_STORAGE_CONFIG, useValue: configuration.mediaStorage },
              { provide: MEDIA_PROCESSING_CONFIG, useValue: configuration.mediaProcessing },
              DrizzleMediaAccessIssuer,
              DrizzleMediaAssetPublisher,
              S3MediaObjectStorage,
              SharpFfmpegMediaProcessor,
              LegacyQuestionMediaMigrator,
              { provide: MediaAccessIssuer, useExisting: DrizzleMediaAccessIssuer },
              { provide: MediaAssetPublisher, useExisting: DrizzleMediaAssetPublisher },
              { provide: MediaObjectStorage, useExisting: S3MediaObjectStorage },
              { provide: MediaProcessor, useExisting: SharpFfmpegMediaProcessor },
            ]
          : [
              { provide: MediaAccessIssuer, useValue: { issue: unavailable } },
              { provide: MediaAssetPublisher, useValue: { publish: unavailable, discard: unavailable } },
            ]),
      ],
      exports: [MediaMutationService, DrizzleMediaAssetLifecycle, MediaAccessIssuer],
    };
  }
}
