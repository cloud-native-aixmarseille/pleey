import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { readDatabaseConnectionString } from '@pleey/backend-database/configuration';
import { GamesConfiguration } from '@pleey/backend-games/configuration';
import { IdentityConfiguration } from '@pleey/backend-identity/configuration';
import { type TokenConfig } from '@pleey/backend-identity/domain';
import { MediaConfiguration } from '@pleey/backend-media/configuration';
import { PartiesConfiguration } from '@pleey/backend-parties/configuration';
import { type OpenTelemetryConfig, TelemetryConfiguration } from '@pleey/backend-telemetry/configuration';
import type { AppRuntimeConfiguration } from './app-runtime-configuration.token.js';
import type { AppServerConfig } from './app-server-config.token.js';
import type { GameSocketCorsOptions } from './game-socket-cors-options.token.js';
import { readTrustedProxyCidrs } from './trusted-proxy-cidrs.js';

export class AppConfiguration {
  private readonly runtimeConfiguration: AppRuntimeConfiguration;

  constructor(private readonly environment: AppEnvironment) {
    this.runtimeConfiguration = Object.freeze({
      ...new IdentityConfiguration(environment).read(),
      ...new MediaConfiguration(environment).read(),
      ...new GamesConfiguration(environment).read(),
      ...new PartiesConfiguration(environment).read(),
      applicationVersion: environment.getRequiredString('APP_VERSION'),
      feedbackUrl: this.readFeedbackUrl(),
      databaseConnectionString: readDatabaseConnectionString(environment),
      gameSocketCorsOptions: this.createGameSocketCorsOptions(),
      server: {
        trustedProxyCidrs: readTrustedProxyCidrs(environment.getRequiredStringAllowEmpty('TRUSTED_PROXY_CIDRS')),
        graphiqlEnabled: environment.getBoolean('GRAPHQL_GRAPHIQL_ENABLED'),
        graphqlIntrospectionEnabled: environment.getBoolean('GRAPHQL_INTROSPECTION_ENABLED'),
        graphqlSchemaOutputPath: environment.getOptionalString('GRAPHQL_SCHEMA_OUTPUT_PATH'),
        i18nWatchEnabled: environment.getBoolean('I18N_WATCH_ENABLED'),
        port: environment.getPort('PORT'),
      },
      telemetry: new TelemetryConfiguration(environment).read(),
    });
  }

  getRuntimeConfiguration(): AppRuntimeConfiguration {
    return this.runtimeConfiguration;
  }

  getJwtSecret(): string {
    return this.runtimeConfiguration.jwtSecret;
  }

  getApplicationVersion(): string {
    return this.runtimeConfiguration.applicationVersion;
  }

  getAccessTokenConfig(): TokenConfig {
    return this.runtimeConfiguration.accessToken;
  }

  getRefreshTokenConfig(): TokenConfig {
    return this.runtimeConfiguration.refreshToken;
  }

  getDatabaseConnectionString(): string {
    return this.runtimeConfiguration.databaseConnectionString;
  }

  getAuthPublicApiBaseUrl(): string | undefined {
    return this.runtimeConfiguration.authPublicApiBaseUrl;
  }

  getGameSocketCorsOptions(): GameSocketCorsOptions {
    return this.runtimeConfiguration.gameSocketCorsOptions;
  }

  getServerConfig(): AppServerConfig {
    return this.runtimeConfiguration.server;
  }

  getTelemetryConfig(): OpenTelemetryConfig {
    return this.runtimeConfiguration.telemetry;
  }

  getPlayableContentImportMaxFileSizeBytes(): number {
    return this.runtimeConfiguration.playableContentImportMaxFileSizeBytes;
  }

  private readFeedbackUrl(): string {
    const value = this.environment.getOptionalString('FEEDBACK_URL');
    if (!value) return '';
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new AppConfigurationError('FEEDBACK_URL must be an HTTP(S) URL without credentials');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new AppConfigurationError('FEEDBACK_URL must be an HTTP(S) URL without credentials');
    }
    return url.toString();
  }

  private createGameSocketCorsOptions(): GameSocketCorsOptions {
    const origins = this.environment
      .getRequiredString('CORS_ORIGIN')
      .split(',')
      .map((origin) => origin.trim());
    if (origins.length === 1 && origins[0] === '*') return { origin: '*', credentials: false };
    for (const origin of origins) {
      let url: URL;
      try {
        url = new URL(origin);
      } catch {
        throw new AppConfigurationError('CORS_ORIGIN must contain HTTP(S) origins or a single wildcard');
      }
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin)
        throw new AppConfigurationError('CORS_ORIGIN must contain HTTP(S) origins or a single wildcard');
    }
    return { origin: origins, credentials: true };
  }
}
