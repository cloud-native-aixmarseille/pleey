import { AppConfigurationError, AppEnvironment } from '@pleey/backend-configuration';

export interface AutoscalingObservationIdentity {
  readonly namespace: string;
  readonly pod: string;
}

export type OpenTelemetryConfig = {
  consoleDiagnosticsEnabled: boolean;
  consoleExportersEnabled: boolean;
  consoleLogsEnabled: boolean;
  endpoint?: string;
  environment: string;
  headersJson?: string;
  metricsEndpoint?: string;
};

export class TelemetryConfiguration {
  constructor(private readonly environment: AppEnvironment) {}

  read(): OpenTelemetryConfig {
    return {
      consoleDiagnosticsEnabled: this.environment.getBoolean('OTEL_CONSOLE_DIAGNOSTICS_ENABLED'),
      consoleExportersEnabled: this.environment.getBoolean('OTEL_CONSOLE_EXPORTERS_ENABLED'),
      consoleLogsEnabled: this.environment.getBoolean('OTEL_CONSOLE_LOGS_ENABLED'),
      endpoint: this.environment.getOptionalString('OTEL_EXPORTER_OTLP_ENDPOINT'),
      environment: this.environment.getRequiredString('NODE_ENV'),
      headersJson: this.environment.getOptionalString('OTEL_EXPORTER_OTLP_HEADERS'),
      metricsEndpoint: this.readMetricsEndpoint(),
    };
  }

  readAutoscalingIdentity(): AutoscalingObservationIdentity | undefined {
    if (!this.environment.getBooleanOrDefault('AUTOSCALING_METRICS_ENABLED', false)) return undefined;
    if (!this.readMetricsEndpoint())
      throw new AppConfigurationError('Autoscaling requires OTEL_EXPORTER_OTLP_METRICS_ENDPOINT');
    return {
      namespace: this.environment.getRequiredString('POD_NAMESPACE'),
      pod: this.environment.getRequiredString('POD_NAME'),
    };
  }

  private readMetricsEndpoint(): string | undefined {
    const endpoint = this.environment.getOptionalString('OTEL_EXPORTER_OTLP_METRICS_ENDPOINT');
    if (!endpoint) return undefined;
    try {
      const url = new URL(endpoint);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error();
      return url.href;
    } catch {
      throw new AppConfigurationError(
        'OTEL_EXPORTER_OTLP_METRICS_ENDPOINT must be an HTTP(S) metrics URL without credentials',
      );
    }
  }
}
