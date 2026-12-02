import { AppEnvironment } from '@pleey/backend-configuration';

export type OpenTelemetryConfig = {
  consoleDiagnosticsEnabled: boolean;
  consoleExportersEnabled: boolean;
  consoleLogsEnabled: boolean;
  endpoint?: string;
  environment: string;
  headersJson?: string;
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
    };
  }
}
