import { ok as assert } from 'node:assert';
import { createConnection } from 'node:net';
import { URL } from 'node:url';
import { DiagConsoleLogger, DiagLogLevel, diag, type LoggerProvider, logs } from '@opentelemetry/api';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { defaultResource, resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor, ConsoleLogRecordExporter } from '@opentelemetry/sdk-logs';
import { ConsoleMetricExporter, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

import type { OpenTelemetryConfig } from './configuration/telemetry-configuration.js';

let telemetryConfig: OpenTelemetryConfig | undefined;

function createResource(config: OpenTelemetryConfig) {
  return defaultResource().merge(
    resourceFromAttributes({
      [ATTR_SERVICE_NAME]: 'quiz-backend',
      [ATTR_SERVICE_VERSION]: '1.0.0',
      environment: config.environment,
    }),
  );
}

let otelSDK: NodeSDK | null = null;

let initialization: Promise<void> | undefined;

export function getLoggerProvider(): LoggerProvider {
  assert(otelSDK, 'OpenTelemetry must be initialized before accessing the logger provider');
  return logs.getLoggerProvider();
}

export function isTelemetryConsoleLoggingEnabled(): boolean {
  assert(telemetryConfig, 'OpenTelemetry must be initialized before reading its configuration');
  return telemetryConfig.consoleLogsEnabled;
}

function parseHeaders(headersJson?: string): Record<string, string> | undefined {
  if (!headersJson) return undefined;

  try {
    return JSON.parse(headersJson) as Record<string, string>;
  } catch (error: unknown) {
    console.warn('[Telemetry] Failed to parse OTEL_EXPORTER_OTLP_HEADERS, ignoring value.', error);
    return undefined;
  }
}

async function isEndpointReachable(endpoint: string): Promise<boolean> {
  try {
    const target = new URL(endpoint);
    const port = target.port ? Number(target.port) : 4318;

    return await new Promise((resolve) => {
      const socket = createConnection({ host: target.hostname, port, timeout: 2000 }, () => {
        socket.end();
        resolve(true);
      });

      socket.on('error', () => {
        socket.destroy();
        resolve(false);
      });

      socket.on('timeout', () => {
        socket.destroy();
        resolve(false);
      });
    });
  } catch (error) {
    console.warn('[Telemetry] Invalid OTLP endpoint provided, using console exporters instead.', error);
    return false;
  }
}

function buildExporters(useConsoleExporters: boolean, endpoint?: string, headersJson?: string) {
  if (!useConsoleExporters && !endpoint) {
    return {};
  }

  const headers = endpoint ? parseHeaders(headersJson) : undefined;

  const traceExporter =
    !useConsoleExporters && endpoint
      ? new OTLPTraceExporter({
          url: `${endpoint}/v1/traces`,
          headers,
        })
      : undefined;

  const metricExporter =
    !useConsoleExporters && endpoint
      ? new OTLPMetricExporter({
          url: `${endpoint}/v1/metrics`,
          headers,
        })
      : useConsoleExporters
        ? new ConsoleMetricExporter()
        : undefined;

  const logExporter =
    !useConsoleExporters && endpoint
      ? new OTLPLogExporter({
          url: `${endpoint}/v1/logs`,
          headers,
        })
      : useConsoleExporters
        ? new ConsoleLogRecordExporter()
        : undefined;

  return { traceExporter, metricExporter, logExporter };
}

/**
 * Initialize OpenTelemetry SDK
 * Should be called before any other application code
 */
async function initializeSDK(config: OpenTelemetryConfig): Promise<void> {
  if (otelSDK) {
    return;
  }

  const resource = createResource(config);

  if (config.consoleDiagnosticsEnabled) {
    diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.INFO);
  }

  const endpoint = config.endpoint?.trim();
  let activeEndpoint = endpoint;
  let useConsoleExporters = !endpoint && config.consoleExportersEnabled;

  if (endpoint && !(await isEndpointReachable(endpoint))) {
    activeEndpoint = undefined;
    if (config.consoleExportersEnabled) {
      console.warn(`[Telemetry] Unable to reach OTLP endpoint ${endpoint}. Falling back to console exporters.`);
      useConsoleExporters = true;
    } else {
      console.warn(`[Telemetry] Unable to reach OTLP endpoint ${endpoint}. Telemetry exporters are disabled.`);
    }
  }

  const {
    traceExporter,
    metricExporter: diagnosticsMetricExporter,
    logExporter,
  } = buildExporters(useConsoleExporters, activeEndpoint, config.headersJson);
  // Demand export retries independently of optional diagnostic collector availability.
  const metricExporter = config.metricsEndpoint
    ? new OTLPMetricExporter({
        url: config.metricsEndpoint,
        headers: parseHeaders(config.headersJson),
        timeoutMillis: 2000,
      })
    : diagnosticsMetricExporter;

  const sdk = new NodeSDK({
    resource,
    traceExporter,
    spanProcessors: traceExporter ? undefined : [],
    logRecordProcessors: logExporter ? [new BatchLogRecordProcessor({ exporter: logExporter })] : [],
    metricReaders: metricExporter
      ? [
          new PeriodicExportingMetricReader({
            exporter: metricExporter,
            exportIntervalMillis: config.metricsEndpoint ? 5000 : 60000,
            exportTimeoutMillis: config.metricsEndpoint ? 3000 : 30000,
          }),
        ]
      : [],
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': {
          enabled: false,
        },
      }),
    ],
  });

  otelSDK = sdk;
  sdk.start();
  telemetryConfig = config;
}

export function initializeOpenTelemetry(config: OpenTelemetryConfig): Promise<void> {
  initialization ??= initializeSDK(config);
  return initialization;
}

export async function shutdownOpenTelemetry(): Promise<void> {
  await initialization?.catch(() => undefined);
  const sdk = otelSDK;
  otelSDK = null;
  telemetryConfig = undefined;
  initialization = undefined;
  await sdk?.shutdown();
}
