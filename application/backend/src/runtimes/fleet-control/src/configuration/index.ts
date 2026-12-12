import { isAbsolute } from 'node:path';
import {
  AppConfigurationError,
  type AppEnvironment,
  CoordinationConfiguration,
  type CoordinationConnectionConfiguration,
  FleetControlConfiguration,
} from '@pleey/backend-configuration';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';

export enum FleetPlatformKind {
  COMPOSE = 'compose',
  KUBERNETES = 'kubernetes',
}
export interface ComposeFleetConfiguration {
  readonly kind: FleetPlatformKind.COMPOSE;
  readonly project: string;
  readonly network: string;
  readonly routesDirectory: string;
}
export interface KubernetesFleetConfiguration {
  readonly kind: FleetPlatformKind.KUBERNETES;
  readonly namespace: string;
  readonly release: string;
  readonly gatewayName: string;
  readonly gatewayNamespace: string;
  readonly gatewaySection: string;
}
export interface FleetRuntimeConfiguration {
  readonly platform: ComposeFleetConfiguration | KubernetesFleetConfiguration;
  readonly publicOrigin: string;
  readonly routeProbeOrigin: string;
  readonly token: string;
  readonly port: number;
  readonly realtimePort: number;
  readonly connection: CoordinationConnectionConfiguration;
  readonly reconcileIntervalMs: number;
}
export const FleetRuntimeConfigurationProvider = Symbol('FleetRuntimeConfiguration');

export function loadFleetConfiguration(
  environment: AppEnvironment,
  capabilities: CapabilityValues,
): FleetRuntimeConfiguration {
  if (!capabilities[Capability.DISTRIBUTED_PARTIES])
    throw new AppConfigurationError('Fleet control requires distributed parties');
  const name = (key: string) => {
    const value = environment.getRequiredString(key);
    if (!/^[a-z0-9][a-z0-9_.-]{0,62}$/.test(value))
      throw new AppConfigurationError(`${key} must be a bounded platform name`);
    return value;
  };
  const origin = (key: string) => {
    const url = new URL(environment.getRequiredString(key));
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
      throw new AppConfigurationError(`${key} must be an HTTP(S) origin`);
    return url.origin;
  };
  const kind = environment.getRequiredString('FLEET_PLATFORM');
  let platform: FleetRuntimeConfiguration['platform'];
  if (kind === FleetPlatformKind.COMPOSE) {
    const routesDirectory = environment.getRequiredString('FLEET_ROUTES_DIRECTORY');
    if (!isAbsolute(routesDirectory)) throw new AppConfigurationError('FLEET_ROUTES_DIRECTORY must be absolute');
    platform = { kind, project: name('COMPOSE_PROJECT_NAME'), network: name('FLEET_COMPOSE_NETWORK'), routesDirectory };
  } else if (kind === FleetPlatformKind.KUBERNETES) {
    platform = {
      kind,
      namespace: name('POD_NAMESPACE'),
      release: name('FLEET_RELEASE_NAME'),
      gatewayName: name('FLEET_GATEWAY_NAME'),
      gatewayNamespace: name('FLEET_GATEWAY_NAMESPACE'),
      gatewaySection: name('FLEET_GATEWAY_SECTION'),
    };
  } else throw new AppConfigurationError('FLEET_PLATFORM must be compose or kubernetes');
  const publicOrigin = origin('FRONTEND_URL');
  return {
    platform,
    publicOrigin,
    routeProbeOrigin: environment.has('FLEET_ROUTE_PROBE_ORIGIN') ? origin('FLEET_ROUTE_PROBE_ORIGIN') : publicOrigin,
    token: new FleetControlConfiguration(environment).read().token,
    port: environment.has('PORT') ? environment.getPort('PORT') : 3000,
    realtimePort: environment.has('REALTIME_PORT') ? environment.getPort('REALTIME_PORT') : 3001,
    connection: new CoordinationConfiguration(environment).read(),
    reconcileIntervalMs: environment.has('FLEET_RECONCILE_INTERVAL_MS')
      ? environment.getBoundedInteger('FLEET_RECONCILE_INTERVAL_MS', 1000, 10000)
      : 2000,
  };
}
