import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { parties, partyParticipants } from '@pleey/backend-database/schema';
import type { GuestParticipationRetirement } from '@pleey/backend-identity/persistence';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { PartyIdentityMutationPolicy } from '../../domain/player/services/party-identity-mutation-policy.js';
export class DrizzleGuestParticipationRetirement implements GuestParticipationRetirement {
  constructor(private readonly policy: PartyIdentityMutationPolicy) {}
  async detachEndedHistory(transaction: DatabaseTransaction, userId: string): Promise<void> {
    await transaction
      .update(partyParticipants)
      .set(this.policy.detachEndedHistory())
      .where(
        and(
          eq(partyParticipants.userId, userId),
          inArray(
            partyParticipants.partyId,
            transaction.select({ id: parties.id }).from(parties).where(isNotNull(parties.endedAt)),
          ),
        ),
      );
  }
}
