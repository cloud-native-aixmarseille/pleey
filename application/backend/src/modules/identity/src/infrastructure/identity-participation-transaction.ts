import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { identityRetirements, identityTransfers, users } from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { IdentityParticipationPolicy } from '../domain/services/identity-participation-policy.js';
import { IdentityTransferPolicy } from '../domain/services/identity-transfer-policy.js';
import type { ExpiringParticipation } from '../domain/types/guest-retirement.js';
import type { IdentityTransferAction, IdentityTransferView } from '../domain/types/identity-transfer.js';
import { identityTransferView } from './identity-transfer-record.js';
export class IdentityParticipationTransaction {
  constructor(private readonly policy: IdentityParticipationPolicy) {}
  async lockExpiration(transaction: DatabaseTransaction, operation: ExpiringParticipation): Promise<boolean> {
    const [user] = await transaction.select().from(users).where(eq(users.id, operation.userId)).for('update');
    if (!user) return false;
    const [intent] = await transaction
      .select()
      .from(identityRetirements)
      .where(eq(identityRetirements.userId, user.id))
      .for('update');
    const [transfer] = await transaction
      .select({ id: identityTransfers.id })
      .from(identityTransfers)
      .where(
        and(
          eq(identityTransfers.sourceUserId, user.id),
          inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates),
        ),
      )
      .limit(1);
    this.policy.assertExpiration(operation, user.isAnonymous, intent, Boolean(transfer));
    return true;
  }
  async lockTransfer(transaction: DatabaseTransaction, operation: IdentityTransferAction) {
    const identities = await transaction
      .select()
      .from(users)
      .where(inArray(users.id, [operation.sourceUserId, operation.targetUserId]))
      .orderBy(users.id)
      .for('update');
    const [intent] = await transaction
      .select()
      .from(identityTransfers)
      .where(eq(identityTransfers.id, operation.transferId))
      .for('update');
    if (!intent || !this.policy.provesTransfer(operation, intent))
      throw new OperationalError('IDENTITY_TRANSFER_PROOF_MISSING');
    const view = identityTransferView(intent);
    return {
      id: intent.id,
      authorize: async (
        source: Parameters<IdentityParticipationPolicy['assertDecision']>[2],
        targets: Parameters<IdentityParticipationPolicy['assertDecision']>[3],
      ) => {
        const {
          rows: [clock],
        } = await transaction.execute<{ now: number }>(
          sql`SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now`,
        );
        const retirements = await transaction
          .select({ userId: identityRetirements.userId })
          .from(identityRetirements)
          .where(
            inArray(
              identityRetirements.userId,
              identities.map((user) => user.id),
            ),
          );
        this.policy.assertTransferAuthority(
          operation,
          intent,
          identities.find((user) => user.id === operation.sourceUserId),
          identities.find((user) => user.id === operation.targetUserId),
          retirements.length > 0,
          Number(clock.now),
        );
        this.policy.assertDecision(operation, view, source, targets);
      },
      record: async (effect: IdentityTransferView['committedEffects'][number]) => {
        await transaction
          .update(identityTransfers)
          .set({ committedEffects: [...view.committedEffects, effect] })
          .where(eq(identityTransfers.id, intent.id));
      },
    };
  }
}
