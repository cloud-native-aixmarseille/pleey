import { Module } from '@nestjs/common';
import { MediaMutationService } from '@pleey/backend-media/application';
import {
  MediaAccessIssuer,
  MediaAssetPublisher,
  MediaObjectStorage,
  MediaProcessor,
} from '@pleey/backend-media/domain';
import {
  LegacyQuestionMediaMigrator,
  MediaAssetCleanupWorker,
  PrismaMediaAccessIssuer,
  PrismaMediaAssetLifecycle,
  PrismaMediaAssetPublisher,
  S3MediaObjectStorage,
  SharpFfmpegMediaProcessor,
} from '@pleey/backend-media/infrastructure';
import { DatabaseModule } from '../database/database-module.js';

@Module({
  imports: [DatabaseModule],
  providers: [
    MediaMutationService,
    PrismaMediaAccessIssuer,
    { provide: MediaAccessIssuer, useExisting: PrismaMediaAccessIssuer },
    PrismaMediaAssetLifecycle,
    PrismaMediaAssetPublisher,
    S3MediaObjectStorage,
    SharpFfmpegMediaProcessor,
    MediaAssetCleanupWorker,
    LegacyQuestionMediaMigrator,
    { provide: MediaAssetPublisher, useExisting: PrismaMediaAssetPublisher },
    { provide: MediaObjectStorage, useExisting: S3MediaObjectStorage },
    { provide: MediaProcessor, useExisting: SharpFfmpegMediaProcessor },
  ],
  exports: [MediaMutationService, PrismaMediaAssetLifecycle, MediaAccessIssuer],
})
export class MediaModule {}
