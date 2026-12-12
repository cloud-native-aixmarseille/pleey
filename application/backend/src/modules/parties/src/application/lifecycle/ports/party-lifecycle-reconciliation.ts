import type { CoordinationStart } from './party-coordination.js';

export abstract class PartyLifecycleReconciliation {
  abstract expiredParties(after: string | null, limit: number): Promise<readonly string[]>;
  abstract unfinished(installationId: string): Promise<readonly CoordinationStart[]>;
  abstract requestDelivery(operation: CoordinationStart): Promise<void>;
}
