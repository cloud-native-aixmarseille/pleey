import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
export interface PartyOwnershipHandle {
  readonly authority: PartyAuthority;
  readonly signal: AbortSignal;
  /** A conservative local deadline, checked before every publication as well as mutations. */
  readonly held: boolean;
  release(): Promise<void>;
}
export interface PreparedPartyOwnership {
  readonly operationId: string;
  readonly roomId: string;
  readonly generation: number;
}
export interface PartyOwnership {
  acquire(
    partyId: string,
    signal?: AbortSignal,
    preparation?: PreparedPartyOwnership,
  ): Promise<PartyOwnershipHandle | null>;
}
