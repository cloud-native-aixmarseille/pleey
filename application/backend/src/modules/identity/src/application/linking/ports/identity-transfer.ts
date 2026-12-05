import { IdentityTransferChoice } from '@pleey/domain/identity';
import type {
  IdentityAuthority,
  IdentityTransferAction,
  IdentityTransferView,
  VerifiedIdentityTransfer,
} from '../../../domain/types/identity-transfer.js';

export const IdentityTransferStoreProvider = Symbol('IdentityTransferStore');
export interface IdentityTransferStore {
  prepare(authority: IdentityAuthority, intentId: string): Promise<IdentityTransferView>;
  verify(proof: VerifiedIdentityTransfer): Promise<void>;
  read(authority: IdentityAuthority, intentId: string): Promise<IdentityTransferView>;
  decide(
    authority: IdentityAuthority,
    intentId: string,
    generation: number,
    choice: IdentityTransferChoice,
  ): Promise<IdentityTransferView>;
  next(intentId: string): Promise<IdentityTransferAction | null>;
  expire(limit: number): Promise<number>;
}

export const ParticipationIdentityTransferProvider = Symbol('ParticipationIdentityTransfer');
export interface ParticipationIdentityTransfer {
  /** Applies a current transfer through the authoritative game lane, with effect and receipt in one transaction. */
  execute(action: IdentityTransferAction, signal?: AbortSignal): Promise<void>;
}
