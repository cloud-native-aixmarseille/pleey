import { type DynamicModule, Global, Module } from '@nestjs/common';
import { DATABASE_CONNECTION_STRING } from '@pleey/backend-database/runtime';
import { PASSWORD_RESET_TOKEN_LIFETIME_MS } from '@pleey/backend-identity/application';
import { ACCESS_TOKEN_CONFIG, REFRESH_TOKEN_CONFIG } from '@pleey/backend-identity/domain';
import { AUTH_JWT_SECRET, CAPTCHA_CONFIG, PASSWORD_RECOVERY_CONFIG } from '@pleey/backend-identity/infrastructure';
import { MEDIA_PROCESSING_CONFIG, MEDIA_STORAGE_CONFIG } from '@pleey/backend-media/infrastructure';
import { PARTY_SESSION_RECOVERY_WINDOW_MS } from '../presentation/game/party/realtime/party-session-recovery-window-ms.token.js';
import { PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN } from '../presentation/game/types/shared/graphql/playable-content-upload.constants.js';
import { APP_VERSION } from '../presentation/health/http/app-version.token.js';
import { AUTH_PUBLIC_API_BASE_URL } from '../presentation/identity/shared/auth-public-api-base-url.token.js';
import { APP_RUNTIME_CONFIGURATION, type AppRuntimeConfiguration } from './app-runtime-configuration.token.js';
import { APP_SERVER_CONFIG } from './app-server-config.token.js';
import { GAME_SOCKET_CORS_OPTIONS } from './game-socket-cors-options.token.js';

@Global()
@Module({
  providers: [
    {
      provide: MEDIA_STORAGE_CONFIG,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.mediaStorage,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: MEDIA_PROCESSING_CONFIG,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.mediaProcessing,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: CAPTCHA_CONFIG,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.captcha,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: PASSWORD_RECOVERY_CONFIG,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.passwordRecovery,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: PASSWORD_RESET_TOKEN_LIFETIME_MS,
      useFactory: (configuration: AppRuntimeConfiguration) =>
        configuration.passwordRecovery.resetTokenLifetimeMinutes * 60 * 1000,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: APP_SERVER_CONFIG,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.server,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: APP_VERSION,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.applicationVersion,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: AUTH_JWT_SECRET,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.jwtSecret,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: ACCESS_TOKEN_CONFIG,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.accessToken,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: REFRESH_TOKEN_CONFIG,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.refreshToken,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: DATABASE_CONNECTION_STRING,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.databaseConnectionString,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: AUTH_PUBLIC_API_BASE_URL,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.authPublicApiBaseUrl,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: GAME_SOCKET_CORS_OPTIONS,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.gameSocketCorsOptions,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: PARTY_SESSION_RECOVERY_WINDOW_MS,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.partySessionRecoveryWindowMs,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
    {
      provide: PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN,
      useFactory: (configuration: AppRuntimeConfiguration) => configuration.playableContentImportMaxFileSizeBytes,
      inject: [APP_RUNTIME_CONFIGURATION],
    },
  ],
  exports: [
    MEDIA_STORAGE_CONFIG,
    MEDIA_PROCESSING_CONFIG,
    CAPTCHA_CONFIG,
    PASSWORD_RECOVERY_CONFIG,
    PASSWORD_RESET_TOKEN_LIFETIME_MS,
    APP_RUNTIME_CONFIGURATION,
    APP_SERVER_CONFIG,
    APP_VERSION,
    AUTH_JWT_SECRET,
    ACCESS_TOKEN_CONFIG,
    REFRESH_TOKEN_CONFIG,
    DATABASE_CONNECTION_STRING,
    AUTH_PUBLIC_API_BASE_URL,
    GAME_SOCKET_CORS_OPTIONS,
    PARTY_SESSION_RECOVERY_WINDOW_MS,
    PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES_TOKEN,
  ],
})
// biome-ignore lint/complexity/noStaticOnlyClass: Native Nest dynamic modules use a decorated class and a registration factory.
export class AppConfigModule {
  static register(configuration: AppRuntimeConfiguration): DynamicModule {
    return {
      module: AppConfigModule,
      providers: [{ provide: APP_RUNTIME_CONFIGURATION, useValue: configuration }],
    };
  }
}
