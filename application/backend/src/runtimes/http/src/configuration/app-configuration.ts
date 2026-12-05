import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';
import { GamesConfiguration } from '@pleey/backend-games/configuration';
import { IdentityConfiguration } from '@pleey/backend-identity/configuration';
import { MediaConfiguration } from '@pleey/backend-media/configuration';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';
import type { AppRuntimeConfiguration } from './app-runtime-configuration.token.js';
import { readTrustedProxyCidrs } from './trusted-proxy-cidrs.js';

export class AppConfiguration {
  constructor(
    private readonly environment: AppEnvironment,
    private readonly capabilities: CapabilityValues,
  ) {}

  getRuntimeConfiguration(): AppRuntimeConfiguration {
    const environment = this.environment;
    return Object.freeze({
      capabilities: this.capabilities,
      identity: {
        ...new IdentityConfiguration(environment).read(this.capabilities),
        email: this.capabilities[Capability.EMAIL],
      },
      ...(this.capabilities[Capability.MEDIA]
        ? new MediaConfiguration(environment).read()
        : { mediaStorage: null, mediaProcessing: null }),
      ...(this.capabilities[Capability.IMPORTS]
        ? new GamesConfiguration(environment).read()
        : { playableContentImportMaxFileSizeBytes: 1024 }),
      applicationVersion: environment.getRequiredString('APP_VERSION'),
      feedbackUrl: this.readFeedbackUrl(),
      server: {
        trustedProxyCidrs: readTrustedProxyCidrs(environment.getOptionalString('TRUSTED_PROXY_CIDRS') ?? ''),
        graphiqlEnabled: environment.getBooleanOrDefault('GRAPHQL_GRAPHIQL_ENABLED', false),
        graphqlIntrospectionEnabled: environment.getBooleanOrDefault('GRAPHQL_INTROSPECTION_ENABLED', false),
        graphqlSchemaOutputPath: environment.getOptionalString('GRAPHQL_SCHEMA_OUTPUT_PATH'),
        i18nWatchEnabled: environment.getBooleanOrDefault('I18N_WATCH_ENABLED', false),
        port: environment.has('PORT') ? environment.getPort('PORT') : 3000,
      },
    });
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
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new AppConfigurationError('FEEDBACK_URL must be an HTTP(S) URL without credentials');
    return url.toString();
  }
}
