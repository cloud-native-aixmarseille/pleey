import type { PartyTransfer } from '../../../domain/lifecycle/entities/party-transfer.js';

export abstract class PartyRecoveryRequests {
  abstract request(installationId: string, partyId: string): Promise<PartyTransfer | null>;
}
