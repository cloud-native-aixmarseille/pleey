import {
  IdentityTransferChoice,
  IdentityTransferConflictKind,
  IdentityTransferEffectKind,
  IdentityTransferState,
} from '@pleey/domain/identity';
export interface IdentityLinking {
  readonly id: string;
  readonly generation: number;
  readonly state: IdentityTransferState;
  readonly expiresAt: string;
  readonly conflict: { readonly kind: IdentityTransferConflictKind; readonly partyId: string } | null;
  readonly committedEffects: readonly {
    readonly kind: IdentityTransferEffectKind;
    readonly partyId: string;
  }[];
  readonly partialEffects: boolean;
}

export type IdentityLinkingChoice = IdentityTransferChoice;
export enum IdentityAccessResultKind {
  AUTHENTICATED = 'authenticated',
  LINKING = 'linking',
}
export type IdentityAccessResult =
  | { readonly kind: IdentityAccessResultKind.AUTHENTICATED }
  | { readonly kind: IdentityAccessResultKind.LINKING; readonly transfer: IdentityLinking };
