import type { CoordinationConnectionConfiguration } from '@pleey/backend-configuration';
import type { AutoscalingObservationIdentity } from '@pleey/backend-telemetry/configuration';

export interface DistributedRealtimeConfiguration {
  readonly valkeyUrl: string;
  readonly publicOrigin: string;
  readonly controlPort: number;
  readonly maximumParties: number;
  readonly maximumConnections: number;
  readonly reservationMs: number;
  readonly reattachmentMs: number;
  readonly preparationConcurrency: number;
  readonly coordination: CoordinationConnectionConfiguration;
  readonly autoscalingIdentity?: AutoscalingObservationIdentity;
}
