import { IdentityTransferEffectKind, IdentityTransferState } from '@pleey/domain/identity';
import type { IdentityTransferView, TransferParticipation } from '../../../domain/types/identity-transfer.js';

export class IdentityTransferFixture {
  participation(overrides: Partial<TransferParticipation> = {}): TransferParticipation {
    return {
      id: 'guest-participant',
      partyId: 'party',
      activePlayerClaim: true,
      controllerGeneration: 1,
      ...overrides,
    };
  }
  view(overrides: Partial<IdentityTransferView> = {}): IdentityTransferView {
    return {
      id: 'transfer',
      generation: 1,
      state: IdentityTransferState.VERIFIED,
      consent: null,
      expiresAt: new Date(100_000),
      committedEffects: [],
      ...overrides,
    };
  }
  committedEffect() {
    return {
      kind: IdentityTransferEffectKind.LEFT_OTHER_PARTY,
      participantId: 'account-participant',
      partyId: 'other-party',
    };
  }
}
