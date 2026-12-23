import { createHash } from 'node:crypto';
import type { Database } from '@pleey/backend-database/runtime';
import { parties, partyCommandReceipts, roundExecutions } from '@pleey/backend-database/schema';
import { PartyParticipantStatus, PartyRoundState, PartyStatus } from '@pleey/domain/party';

import { and, eq, sql } from 'drizzle-orm';
import type { PartyTimerPersistence } from '../../application/shared/ports/party-timer-persistence.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import { PartyTimerEvent } from '../../domain/shared/entities/party-timer-event.js';
import { PartyTimerPolicy } from '../../domain/shared/services/party-timer-policy.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { recordUnansweredParticipants } from './close-round-execution.js';

export class DrizzlePartyTimerPersistence implements PartyTimerPersistence {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyTimerPolicy,
  ) {}
  async advance(
    authority: PartyAuthority,
    roundExecutionId: string,
    event: PartyTimerEvent.OPEN | PartyTimerEvent.CLOSE | PartyTimerEvent.COMPLETE,
  ): Promise<boolean> {
    return this.database.transaction(async (transaction) => {
      await lockPartyAuthority(transaction, authority);
      const [party] = await transaction
        .select({
          id: parties.id,
          currentRoundExecutionId: parties.currentRoundExecutionId,
          revision: parties.revision,
          status: parties.status,
          phase: parties.phase,
          settings: parties.settings,
        })
        .from(parties)
        .where(eq(parties.id, authority.partyId))
        .for('update');
      if (!party || party.currentRoundExecutionId !== roundExecutionId) return false;
      const [round] = await transaction
        .select()
        .from(roundExecutions)
        .where(and(eq(roundExecutions.id, roundExecutionId), eq(roundExecutions.partyId, party.id)))
        .for('update');
      if (!round) return false;
      let counts = { admitted: 0, answered: 0 };
      if (event === PartyTimerEvent.COMPLETE) {
        // Read durable membership and answer counts under the same lock as every party mutation.
        const {
          rows: [observed],
        } = await transaction.execute<{ admitted: number; answered: number }>(sql`
          SELECT count(*)::int AS admitted,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM scores s WHERE s.participant_id = p.id
              AND s.round_execution_id = ${round.id} AND s.selected_action_id IS NOT NULL AND s.deleted_at IS NULL))::int AS answered
          FROM party_participants p WHERE p.party_id = ${party.id} AND p.status = ${PartyParticipantStatus.ADMITTED}`);
        counts = observed;
      }
      // The party/round locks may outwait a valid lease. Recheck authority and
      // capture the decision clock only after every potentially blocking read.
      const nowMs = await lockPartyAuthority(transaction, authority);
      const decision = this.policy.decide(
        {
          status: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus],
          phase: party.phase,
          roundState: round.state,
          nowMs,
          readingEndsAtMs: round.readingEndsAt?.getTime() ?? null,
          closesAtMs: round.closesAt?.getTime() ?? null,
          allowOptionChangeAfterVoting: Boolean(
            (party.settings as { allowOptionChangeAfterVoting?: boolean }).allowOptionChangeAfterVoting,
          ),
          admittedCount: counts.admitted,
          answeredCount: counts.answered,
        },
        event,
      );
      if (!decision) return false;
      if (decision.state === PartyRoundState.OPEN) {
        await transaction
          .update(roundExecutions)
          .set({
            state: decision.state,
            openedAt: new Date(decision.openedAtMs),
            readingEndsAt: null,
            readingRemainingMs: 0,
          })
          .where(eq(roundExecutions.id, round.id));
      } else {
        await transaction
          .update(roundExecutions)
          .set({ state: decision.state, closedAt: sql`clock_timestamp()` })
          .where(eq(roundExecutions.id, round.id));
        await recordUnansweredParticipants(transaction, round, decision.outcome);
      }
      await transaction
        .update(parties)
        .set({
          revision: party.revision + 1,
          phase: decision.phase,
        })
        .where(eq(parties.id, party.id));
      await transaction.insert(partyCommandReceipts).values({
        partyId: party.id,
        actorScope: `timer:${event}`,
        commandId: round.id,
        payloadHash: createHash('sha256')
          .update(JSON.stringify([event, round.id]))
          .digest('hex'),
        outcome: { revision: party.revision + 1 },
      });
      return true;
    });
  }
}
