import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { partyParticipants, scores } from '@pleey/backend-database/schema';
import { PartyAnswerOutcome } from '@pleey/domain/party';
import { sql } from 'drizzle-orm';

/** Capture absent submissions while retaining every already accepted answer and its scoring facts. */
export async function recordUnansweredParticipants(
  transaction: DatabaseTransaction,
  round: { readonly id: string; readonly partyId: string; readonly createdAt: Date },
  outcome: PartyAnswerOutcome.UNANSWERED | PartyAnswerOutcome.VOID,
): Promise<void> {
  await transaction.execute(sql`
    INSERT INTO ${scores} (id, party_id, participant_id, round_execution_id, points, outcome, created_at, updated_at)
    SELECT gen_random_uuid(), ${round.partyId}, ${partyParticipants.id}, ${round.id}, 0, ${outcome}, clock_timestamp(), clock_timestamp()
    FROM ${partyParticipants}
    WHERE ${partyParticipants.partyId} = ${round.partyId}
      AND (${partyParticipants.departedAt} IS NULL OR ${partyParticipants.departedAt} >= ${round.createdAt})
    ON CONFLICT (round_execution_id, participant_id) DO NOTHING
  `);
}
