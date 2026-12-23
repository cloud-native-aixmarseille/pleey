import type { DistributedRealtimeConfiguration } from './distributed-realtime-configuration.js';

export interface RealtimeRuntimeConfiguration {
  readonly distributed?: DistributedRealtimeConfiguration;
  readonly port: number;
  readonly mediaEnabled?: boolean;
  readonly commandFingerprintSecret: string;
  readonly hostname: string;
  readonly publicAddress?: string;
  readonly origins: readonly string[];
  readonly leaseDurationMs: number;
  readonly lockStoreTimeoutMs: number;
  readonly maximumPendingCommands: number;
  readonly patchIntervalMs: number;
  readonly reconnectionSeconds: number;
  readonly maxConnectionsPerParty: number;
  readonly maxMessagesPerSecond: number;
}
export const RealtimeRuntimeConfigurationProvider = Symbol('RealtimeRuntimeConfiguration');
