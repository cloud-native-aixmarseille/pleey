import type { ExpiringParticipation, IdentityTransferAction } from '@pleey/backend-identity/api';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
export interface PartyIdentityMutations {
  expire(authority: PartyAuthority, operation: ExpiringParticipation): Promise<void>;
  transfer(authority: PartyAuthority, operation: IdentityTransferAction): Promise<void>;
}
