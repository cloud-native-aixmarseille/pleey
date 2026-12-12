import {
  AppConfigurationError,
  type AppEnvironment,
  CoordinationConfiguration,
  type CoordinationConnectionConfiguration,
  FleetControlConfiguration,
  type FleetControlConnectionConfiguration,
} from '@pleey/backend-configuration';
import { type AutoscalingObservationIdentity, TelemetryConfiguration } from '@pleey/backend-telemetry/configuration';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';

export interface CoordinationRuntimeConfiguration {
  readonly connection: CoordinationConnectionConfiguration;
  readonly fleet: FleetControlConnectionConfiguration;
  readonly activityConcurrency: number;
  readonly workflowConcurrency: number;
  readonly autoscalingIdentity?: AutoscalingObservationIdentity;
}
export const CoordinationRuntimeConfigurationProvider = Symbol('CoordinationRuntimeConfiguration');

export function loadCoordinationConfiguration(
  environment: AppEnvironment,
  capabilities: CapabilityValues,
): CoordinationRuntimeConfiguration {
  if (!capabilities[Capability.DISTRIBUTED_PARTIES])
    throw new AppConfigurationError('The coordination role requires distributed parties');
  return {
    connection: new CoordinationConfiguration(environment).read(),
    fleet: new FleetControlConfiguration(environment).read(),
    autoscalingIdentity: new TelemetryConfiguration(environment).readAutoscalingIdentity(),
    activityConcurrency: environment.has('COORDINATION_ACTIVITY_CONCURRENCY')
      ? environment.getBoundedInteger('COORDINATION_ACTIVITY_CONCURRENCY', 1, 64)
      : 8,
    workflowConcurrency: environment.has('COORDINATION_WORKFLOW_CONCURRENCY')
      ? environment.getBoundedInteger('COORDINATION_WORKFLOW_CONCURRENCY', 1, 128)
      : 32,
  };
}
