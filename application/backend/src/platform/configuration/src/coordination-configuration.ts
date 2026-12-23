import { AppConfigurationError } from './app-configuration-error.js';
import { AppEnvironment } from './app-environment.js';

/** Shared connection settings only. SDK clients and lifecycle belong to each consuming runtime. */
export interface CoordinationConnectionConfiguration {
  readonly address: string;
  readonly namespace: string;
  readonly tls: boolean;
  readonly apiKey?: string;
  readonly deploymentName: string;
  readonly buildId: string;
  readonly taskQueue: string;
  readonly preparationTaskQueue: string;
}

export class CoordinationConfiguration {
  constructor(private readonly environment: AppEnvironment) {}
  read(): CoordinationConnectionConfiguration {
    const namespace = this.environment.getRequiredString('TEMPORAL_NAMESPACE');
    const deploymentName = this.environment.getRequiredString('TEMPORAL_DEPLOYMENT_NAME');
    const buildId = this.environment.has('TEMPORAL_WORKER_BUILD_ID')
      ? this.environment.getRequiredString('TEMPORAL_WORKER_BUILD_ID')
      : this.environment.getRequiredString('APP_VERSION');
    if (
      ![namespace, buildId].every((value) => /^[A-Za-z0-9._-]{1,128}$/.test(value)) ||
      !/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)?$/.test(deploymentName) ||
      deploymentName.length > 128
    )
      throw new AppConfigurationError(
        'Temporal namespace, deployment and build identifiers must be bounded identifiers',
      );
    return {
      address: this.environment.getRequiredString('TEMPORAL_ADDRESS'),
      namespace,
      tls: this.environment.getBooleanOrDefault('TEMPORAL_TLS', false),
      apiKey: this.environment.getOptionalString('TEMPORAL_API_KEY'),
      deploymentName,
      buildId,
      taskQueue: `${deploymentName}-coordination-v1`,
      preparationTaskQueue: `${deploymentName}-preparation-v1`,
    };
  }
}
