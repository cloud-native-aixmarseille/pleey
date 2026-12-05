import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { parties, partyOwnership, partyParticipants } from '@pleey/backend-database/schema';
import { sql } from 'drizzle-orm';

/** Keep participants and results; restored connection and process identities have no authority. */
export async function invalidateRestoredPartyAuthority(transaction: DatabaseTransaction): Promise<void> {
  await transaction.update(partyOwnership).set({
    workerInstanceId: null,
    leaseToken: null,
    generation: sql`${partyOwnership.generation} + 1`,
    expiresAt: sql`clock_timestamp()`,
  });
  await transaction.update(parties).set({
    hostControllerId: null,
    hostControllerGeneration: sql`${parties.hostControllerGeneration} + 1`,
  });
  await transaction.update(partyParticipants).set({
    controllerId: null,
    controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
  });
}
