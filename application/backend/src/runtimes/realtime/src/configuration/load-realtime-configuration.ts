import { AppEnvironment } from '@pleey/backend-configuration';
import { IdentityConfiguration } from '@pleey/backend-identity/configuration';
import type { AuthenticationModuleConfiguration } from '@pleey/backend-identity/infrastructure';
import { MediaConfiguration } from '@pleey/backend-media/configuration';
import type { MediaStorageConfig } from '@pleey/backend-media/infrastructure';
import { Capability, type CapabilityValues } from '@pleey/domain/capabilities';
import type { RealtimeRuntimeConfiguration } from './realtime-runtime-configuration.js';

export interface RealtimeApplicationConfiguration {
  readonly realtime: RealtimeRuntimeConfiguration;
  readonly identity: AuthenticationModuleConfiguration;
  readonly mediaStorage: MediaStorageConfig | null;
}

export function loadRealtimeConfiguration(
  environment: AppEnvironment,
  capabilities: CapabilityValues,
): RealtimeApplicationConfiguration {
  // Realtime reads native sessions; CAPTCHA and reset endpoints are mounted only by HTTP.
  const identity = { ...new IdentityConfiguration(environment).read({ captcha: false }), email: false };
  const integer = (name: string, fallback: number, minimum: number, maximum: number) =>
    environment.has(name) ? environment.getBoundedInteger(name, minimum, maximum) : fallback;
  return {
    identity,
    mediaStorage: capabilities[Capability.MEDIA] ? new MediaConfiguration(environment).readStorage() : null,
    realtime: {
      port: environment.has('REALTIME_PORT') ? environment.getPort('REALTIME_PORT') : 3001,
      hostname: '0.0.0.0',
      origins: identity.authentication.trustedOrigins,
      commandFingerprintSecret: identity.authentication.secret,
      mediaEnabled: capabilities[Capability.MEDIA],
      leaseDurationMs: integer('REALTIME_LEASE_DURATION_MS', 10000, 3000, 60000),
      lockStoreTimeoutMs: integer('REALTIME_LOCK_TIMEOUT_MS', 2000, 100, 10000),
      maximumPendingCommands: integer('REALTIME_MAXIMUM_PENDING_COMMANDS', 1024, 1, 10000),
      patchIntervalMs: integer('REALTIME_PATCH_INTERVAL_MS', 50, 10, 250),
      reconnectionSeconds: integer('REALTIME_RECONNECTION_SECONDS', 120, 10, 600),
      maxConnectionsPerParty: integer('REALTIME_MAX_CONNECTIONS_PER_PARTY', 512, 201, 4096),
      maxMessagesPerSecond: integer('REALTIME_MAX_MESSAGES_PER_SECOND', 20, 1, 100),
    },
  };
}
