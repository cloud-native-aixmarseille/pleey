import type { GuestRetirementOperation } from '../../../domain/types/guest-retirement.js';
import type { AnonymousParticipationExpiry, GuestRetirement } from '../ports/guest-retirement.js';

export class RetireGuestUseCase {
  constructor(
    private readonly retirement: GuestRetirement,
    private readonly participationExpiry: AnonymousParticipationExpiry,
  ) {}

  async execute(operation: GuestRetirementOperation, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const participants = await this.retirement.pending(operation);
    if (participants === null) return;
    for (const participation of participants) {
      signal?.throwIfAborted();
      await this.participationExpiry.execute(participation, signal);
    }
    signal?.throwIfAborted();
    await this.retirement.finish(operation);
  }
}
