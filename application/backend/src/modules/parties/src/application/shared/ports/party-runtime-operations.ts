import type { ExpiringParticipation, IdentityTransferAction } from '@pleey/backend-identity/api';

export enum PartyRuntimeOperationKind {
  ACTIVATE = 'activate',
  RETIRE = 'retire',
  TRANSFER = 'transfer',
}

/** Server-created lifecycle work only. Player and host commands use native realtime requests. */
export type PartyRuntimeOperation =
  | { readonly version: 1; readonly kind: PartyRuntimeOperationKind.ACTIVATE; readonly partyId: string }
  | { readonly version: 1; readonly kind: PartyRuntimeOperationKind.RETIRE; readonly operation: ExpiringParticipation }
  | {
      readonly version: 1;
      readonly kind: PartyRuntimeOperationKind.TRANSFER;
      readonly operation: IdentityTransferAction;
    };

export const PartyActivationCatalogProvider = Symbol('PartyActivationCatalog');
export interface PartyActivationCatalog {
  /** Persistent parties to reconstruct at startup, in bounded pages. */
  pending(afterId: string | null, limit: number): Promise<readonly string[]>;
}
