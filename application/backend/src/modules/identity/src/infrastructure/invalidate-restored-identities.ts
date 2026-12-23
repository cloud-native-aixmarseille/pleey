import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { authSessions, authVerifications, identityTransfers } from '@pleey/backend-database/schema';
import { IdentityTransferState } from '@pleey/domain/identity';
import { inArray, sql } from 'drizzle-orm';
import { IdentityTransferPolicy } from '../domain/services/identity-transfer-policy.js';

/** Disaster recovery only, under the deployment lock with all serving roles stopped. */
export async function invalidateRestoredIdentities(transaction: DatabaseTransaction): Promise<void> {
  await transaction.delete(authSessions);
  await transaction.delete(authVerifications);
  await transaction
    .update(identityTransfers)
    .set({
      state: sql`CASE WHEN jsonb_array_length(${identityTransfers.committedEffects}) > 0
      THEN ${IdentityTransferState.RESTORE_INVALIDATED_PARTIAL} ELSE ${IdentityTransferState.RESTORE_INVALIDATED} END`,
      generation: sql`${identityTransfers.generation} + 1`,
      targetSessionId: null,
      verifiedAt: null,
      consent: null,
      expiresAt: sql`clock_timestamp()`,
      terminalAt: sql`clock_timestamp()`,
    })
    .where(inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates));
}
