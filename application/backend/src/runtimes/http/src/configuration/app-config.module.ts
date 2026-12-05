import { type DynamicModule, Module } from '@nestjs/common';
import { PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN } from '../presentation/game/types/shared/graphql/playable-content-upload.constants.js';
import { APP_VERSION } from '../presentation/health/http/app-version.token.js';
import { APP_RUNTIME_CONFIGURATION, type AppRuntimeConfiguration } from './app-runtime-configuration.token.js';
import { APP_SERVER_CONFIG } from './app-server-config.token.js';

@Module({})
export class AppConfigModule {
  static register(configuration: AppRuntimeConfiguration): DynamicModule {
    return {
      module: AppConfigModule,
      global: true,
      providers: [
        { provide: APP_RUNTIME_CONFIGURATION, useValue: configuration },
        { provide: APP_SERVER_CONFIG, useValue: configuration.server },
        { provide: APP_VERSION, useValue: configuration.applicationVersion },
        {
          provide: PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN,
          useValue: configuration.playableContentImportMaxFileSizeBytes,
        },
      ],
      exports: [
        APP_RUNTIME_CONFIGURATION,
        APP_SERVER_CONFIG,
        APP_VERSION,
        PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN,
      ],
    };
  }
}
