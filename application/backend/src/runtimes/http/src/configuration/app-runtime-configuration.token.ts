import { type TokenConfig } from '@pleey/backend-identity/domain';
import { type CaptchaConfig, type PasswordRecoveryConfig } from '@pleey/backend-identity/infrastructure';
import { type MediaProcessingConfig, type MediaStorageConfig } from '@pleey/backend-media/infrastructure';
import { type OpenTelemetryConfig } from '@pleey/backend-telemetry/configuration';
import type { AppServerConfig } from './app-server-config.token.js';
import type { GameSocketCorsOptions } from './game-socket-cors-options.token.js';

export type AppRuntimeConfiguration = {
  readonly captcha: CaptchaConfig;
  readonly accessToken: TokenConfig;
  readonly applicationVersion: string;
  readonly feedbackUrl: string;
  readonly authPublicApiBaseUrl?: string;
  readonly databaseConnectionString: string;
  readonly gameSocketCorsOptions: GameSocketCorsOptions;
  readonly jwtSecret: string;
  readonly mediaStorage: MediaStorageConfig;
  readonly mediaProcessing: MediaProcessingConfig;
  readonly partySessionRecoveryWindowMs: number;
  readonly playableContentImportMaxFileSizeBytes: number;
  readonly refreshToken: TokenConfig;
  readonly passwordRecovery: PasswordRecoveryConfig;
  readonly server: AppServerConfig;
  readonly telemetry: OpenTelemetryConfig;
};

export const APP_RUNTIME_CONFIGURATION = Symbol('APP_RUNTIME_CONFIGURATION');
