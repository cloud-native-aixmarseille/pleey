import type { PartyExecutionLocation } from '../entities/party-execution-location.js';

export class PartyExecutionPolicy {
  resolve(facts: {
    readonly exists: boolean;
    readonly leaseRecorded: boolean;
    readonly leaseActive: boolean;
    readonly ownershipOccupied: boolean;
    readonly processId: string | null;
  }): PartyExecutionLocation {
    if (!facts.exists) return { processId: null, mayCreate: false, mayRecover: false };
    if (!facts.leaseRecorded) return { processId: null, mayCreate: true, mayRecover: false };
    return {
      processId: facts.leaseActive ? facts.processId : null,
      mayCreate: false,
      mayRecover: !facts.ownershipOccupied,
    };
  }
}
