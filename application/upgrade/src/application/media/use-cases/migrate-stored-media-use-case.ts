import { Inject, Injectable } from '@nestjs/common';
import { MediaProcessingFiles, MediaSubmissionProcessor } from '@pleey/backend-media/application';
import { MediaErrorCode, MediaOutputPolicy } from '@pleey/backend-media/contracts';
import { isDomainError } from '@pleey/backend-primitives/errors';
import {
  MediaStorageMigration,
  MediaStorageMigrationFailure,
  MediaUpgradeSourceKind,
} from '../media-storage-migration.js';

@Injectable()
export class MigrateStoredMediaUseCase {
  constructor(
    @Inject(MediaStorageMigration) private readonly migrations: MediaStorageMigration,
    @Inject(MediaProcessingFiles) private readonly files: MediaProcessingFiles,
    @Inject(MediaSubmissionProcessor) private readonly processor: MediaSubmissionProcessor,
    private readonly policy: MediaOutputPolicy,
  ) {}
  async execute(id: string, signal: AbortSignal): Promise<void> {
    try {
      signal.throwIfAborted();
      const source = await this.migrations.begin(id);
      if (!source) return;
      const output =
        source.source.kind === MediaUpgradeSourceKind.PUBLISHED
          ? source.source.output
          : await this.files.prepareOutput(
              await this.processor.process(source.profile, source.source.media, signal),
              signal,
              this.policy.maximumOutputBytes(source.profile),
            );
      try {
        await this.files.read(output, this.policy.maximumOutputBytes(source.profile), signal);
        signal.throwIfAborted();
        await this.migrations.publish(id, source.sourceSha256, output);
      } catch (error) {
        await this.files.discard(output.reference);
        throw error;
      }
    } catch (error) {
      if (!signal.aborted && isDomainError(error) && error.code === MediaErrorCode.INVALID_MEDIA)
        await this.migrations.fail(id, MediaStorageMigrationFailure.INVALID_SOURCE);
      throw error;
    }
  }
}
