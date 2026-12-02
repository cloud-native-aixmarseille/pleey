import { AppEnvironment } from '@pleey/backend-configuration';

export class GamesConfiguration {
  constructor(private readonly environment: AppEnvironment) {}
  read() {
    return {
      playableContentImportMaxFileSizeBytes: this.environment.getPositiveInteger(
        'PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES',
      ),
    };
  }
}
