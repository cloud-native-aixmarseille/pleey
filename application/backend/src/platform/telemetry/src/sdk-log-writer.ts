import { Logger, type LoggerService } from '@nestjs/common';

const events = new Set([
  'Worker state changed',
  'Worker failed',
  'Activity failed',
  'Workflow failed',
  'Worker registered',
  'Worker deregistered',
]);
const fields = [
  'sdkComponent',
  'namespace',
  'taskQueue',
  'workflowId',
  'runId',
  'workflowType',
  'activityType',
  'activityId',
  'state',
] as const;

/** SDK error objects and native log text can contain bearer tokens, payloads and connection strings. */
export class SdkLogWriter {
  constructor(private readonly logger: LoggerService = new Logger('Temporal')) {}

  readonly write = (entry: {
    readonly level: string;
    readonly message: string;
    readonly meta?: Record<string, unknown>;
  }): void => {
    const metadata: Record<string, string> = {};
    for (const field of fields) {
      const value = entry.meta?.[field];
      if (typeof value === 'string' && /^[A-Za-z0-9._:/-]{1,256}$/.test(value)) metadata[field] = value;
    }
    const message = JSON.stringify({ event: events.has(entry.message) ? entry.message : 'SDK_EVENT', ...metadata });
    switch (entry.level) {
      case 'ERROR':
        this.logger.error(message);
        break;
      case 'WARN':
        this.logger.warn(message);
        break;
      case 'INFO':
        this.logger.log(message);
        break;
      case 'DEBUG':
        this.logger.debug?.(message);
        break;
      default:
        this.logger.verbose?.(message);
    }
  };
}
