import type { IdentityTransferStore, ParticipationIdentityTransfer } from '../ports/identity-transfer.js';

export class ProcessIdentityTransferUseCase {
  constructor(
    private readonly transfers: IdentityTransferStore,
    private readonly participations: ParticipationIdentityTransfer,
  ) {}

  async execute(intentId: string, signal?: AbortSignal): Promise<void> {
    for (;;) {
      signal?.throwIfAborted();
      const action = await this.transfers.next(intentId);
      if (!action) return;
      await this.participations.execute(action, signal);
    }
  }
}
