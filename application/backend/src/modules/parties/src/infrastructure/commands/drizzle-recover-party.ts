import type { Database } from '@pleey/backend-database/runtime';
import { DatabasePartyStatus, parties, partyOwnership, roundExecutions } from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { GameErrorCode } from '@pleey/domain/errors';
import { eq, sql } from 'drizzle-orm';
import type { RecoverParty } from '../../application/shared/ports/recover-party.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import { PartyRecoveryPolicy } from '../../domain/shared/services/party-recovery-policy.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { recordUnansweredParticipants } from './close-round-execution.js';

export class DrizzleRecoverParty implements RecoverParty {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyRecoveryPolicy,
  ) {}
  async execute(authority: PartyAuthority): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await lockPartyAuthority(transaction, authority, 'update');
      const [ownership] = await transaction
        .select()
        .from(partyOwnership)
        .where(eq(partyOwnership.partyId, authority.partyId));
      if (ownership.recoveredGeneration === authority.generation) return;
      const [party] = await transaction.select().from(parties).where(eq(parties.id, authority.partyId)).for('update');
      if (!party) throw new OperationalError(GameErrorCode.PARTY_NOT_FOUND);
      const round = party.currentRoundExecutionId
        ? ((
            await transaction
              .select()
              .from(roundExecutions)
              .where(eq(roundExecutions.id, party.currentRoundExecutionId))
              .for('update')
          )[0] ?? null)
        : null;
      if (party.currentRoundExecutionId && !round) throw new OperationalError('PARTY_RECONSTRUCTION_INVALID');
      await lockPartyAuthority(transaction, authority, 'update');
      const decision = this.policy.decide(party.endedAt !== null, round?.state ?? null);
      if (decision && round) {
        if (decision.round) {
          await transaction
            .update(roundExecutions)
            .set({
              state: decision.round.state,
              scoringExcluded: decision.round.scoringExcluded,
              interruptedAt: sql`clock_timestamp()`,
            })
            .where(eq(roundExecutions.id, round.id));
          await recordUnansweredParticipants(transaction, round, decision.round.outcome);
        }
        await transaction
          .update(parties)
          .set({ status: DatabasePartyStatus[decision.status], phase: decision.phase, revision: party.revision + 1 })
          .where(eq(parties.id, party.id));
      }
      await transaction
        .update(partyOwnership)
        .set({ recoveredGeneration: authority.generation })
        .where(eq(partyOwnership.partyId, authority.partyId));
    });
  }
}
