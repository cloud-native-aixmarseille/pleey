import { Inject, Injectable } from '@nestjs/common';
import { IdentityTransferChoice } from '@pleey/domain/identity';
import type { IdentityAuthority, IdentityTransferView } from '../../../domain/types/identity-transfer.js';
import { type IdentityTransferStore, IdentityTransferStoreProvider } from '../ports/identity-transfer.js';

@Injectable()
export class ManageIdentityTransferUseCase {
  constructor(@Inject(IdentityTransferStoreProvider) private readonly transfers: IdentityTransferStore) {}
  read(authority: IdentityAuthority, intentId: string): Promise<IdentityTransferView> {
    return this.transfers.read(authority, intentId);
  }
  decide(
    authority: IdentityAuthority,
    intentId: string,
    generation: number,
    choice: IdentityTransferChoice,
  ): Promise<IdentityTransferView> {
    // The store accepts the decision and its native job in one transaction.
    return this.transfers.decide(authority, intentId, generation, choice);
  }
}
