import type { PartyExecutionLocation } from '../../../domain/lifecycle/entities/party-execution-location.js';

export abstract class PartyExecutionLookup {
  abstract resolve(installationId: string, partyId: string): Promise<PartyExecutionLocation>;
}
