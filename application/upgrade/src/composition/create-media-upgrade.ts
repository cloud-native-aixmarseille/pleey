import type { Database } from '@pleey/backend-database/runtime';
import type { FileStorage } from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { QuestionMediaPolicy } from '@pleey/backend-games/domain';
import type { MediaSubmissionProcessor } from '@pleey/backend-media/application';
import { MediaOutputPolicy } from '@pleey/backend-media/contracts';
import { StoredMediaProcessingFiles } from '@pleey/backend-media/infrastructure';
import { ThemeMediaPolicy } from '@pleey/backend-themes/domain';
import { MediaDeliveryUrls } from '@pleey/domain/media';
import { MigrateStoredMediaUseCase } from '../application/media/use-cases/migrate-stored-media-use-case.js';
import { UpgradeStoredMediaUseCase } from '../application/media/use-cases/upgrade-stored-media-use-case.js';
import { MediaUpgradePolicy } from '../domain/media-upgrade-policy.js';
import { DrizzleMediaStorageMigration } from '../infrastructure/media/drizzle-media-storage-migration.js';

export interface MediaUpgradeResources {
  readonly storage: FileStorage;
  readonly processor: MediaSubmissionProcessor;
}

export function createMediaUpgrade(database: Database, resources: MediaUpgradeResources): UpgradeStoredMediaUseCase {
  const staging = new DrizzleFileStaging(database, resources.storage);
  const files = new StoredMediaProcessingFiles(staging, resources.storage);
  const migrations = new DrizzleMediaStorageMigration(
    database,
    staging,
    new MediaOutputPolicy(),
    new MediaDeliveryUrls(),
    new MediaUpgradePolicy(new QuestionMediaPolicy(), new ThemeMediaPolicy()),
  );
  return new UpgradeStoredMediaUseCase(
    migrations,
    new MigrateStoredMediaUseCase(migrations, files, resources.processor, new MediaOutputPolicy()),
  );
}
