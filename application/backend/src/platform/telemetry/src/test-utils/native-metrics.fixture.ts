import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';

class QualificationMetricReader extends MetricReader {
  protected async onForceFlush() {}
  protected async onShutdown() {}
}

/** Native in-process collection, with no exporter, service or background interval. */
export class NativeMetricsFixture {
  private readonly reader = new QualificationMetricReader();
  private readonly provider = new MeterProvider({ readers: [this.reader] });
  constructor() {
    if (!metrics.setGlobalMeterProvider(this.provider)) throw new Error('METRIC_PROVIDER_ALREADY_REGISTERED');
  }
  async collect() {
    const result = await this.reader.collect({ timeoutMillis: 3000 });
    return result.resourceMetrics.scopeMetrics.flatMap((scope) =>
      scope.metrics.flatMap((metric) => metric.dataPoints.map((point) => ({ name: metric.descriptor.name, ...point }))),
    );
  }
  async close() {
    metrics.disable();
    await this.provider.shutdown();
  }
}
