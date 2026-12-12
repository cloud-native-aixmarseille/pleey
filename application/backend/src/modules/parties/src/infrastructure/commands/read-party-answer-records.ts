import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { partyCommandReceipts, partyParticipants, roundExecutions, scores } from '@pleey/backend-database/schema';
import { sql } from 'drizzle-orm';
import type { PartyAnswerBatchFacts } from '../../application/player/services/party-answer-batch.js';

type RoundRecord = NonNullable<PartyAnswerBatchFacts['round']>;
type AnswerRecords = {
  readonly participants: PartyAnswerBatchFacts['participants'];
  readonly receipts: PartyAnswerBatchFacts['receipts'];
  readonly previousScores: PartyAnswerBatchFacts['previousScores'];
  readonly round:
    | (Omit<RoundRecord, 'openedAt' | 'closesAt'> & {
        readonly openedAt: string | null;
        readonly closesAt: string | null;
      })
    | null;
};

/** Load the owning aggregate's facts in one round trip, after identity, authority and party locks. */
export async function readPartyAnswerRecords(
  transaction: DatabaseTransaction,
  partyId: string,
  roundId: string | null,
  participantIds: readonly string[],
  commandIds: readonly string[],
) {
  const {
    rows: [records],
  } = await transaction.execute<AnswerRecords>(sql`
    WITH locked_participants AS MATERIALIZED (
      SELECT id, user_id AS "userId", status, controller_id AS "controllerId",
        controller_generation AS "controllerGeneration", active_player_claim AS "activePlayerClaim"
      FROM ${partyParticipants}
      WHERE party_id = ${partyId} AND id = ANY(${sql.param(participantIds)}::uuid[])
      ORDER BY id FOR UPDATE
    ), locked_round AS MATERIALIZED (
      SELECT id, stage_id AS "stageId", state, scoring_excluded AS "scoringExcluded",
        opened_at AS "openedAt", closes_at AS "closesAt"
      FROM ${roundExecutions} WHERE id = ${roundId} AND party_id = ${partyId} FOR UPDATE
    )
    SELECT
      (SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM locked_participants p) AS participants,
      (SELECT to_jsonb(r) FROM locked_round r) AS round,
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'partyId', party_id, 'actorScope', actor_scope, 'commandId', command_id,
        'payloadHash', payload_hash, 'outcome', outcome
      )), '[]'::jsonb) FROM ${partyCommandReceipts}
        WHERE party_id = ${partyId} AND command_id = ANY(${sql.param(commandIds)}::uuid[])) AS receipts,
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'participantId', participant_id, 'selectedActionId', selected_action_id
      )), '[]'::jsonb) FROM ${scores}
        WHERE round_execution_id = ${roundId} AND participant_id = ANY(${sql.param(participantIds)}::uuid[])) AS "previousScores"`);
  return {
    ...records,
    round: records.round
      ? {
          ...records.round,
          openedAt: records.round.openedAt === null ? null : new Date(records.round.openedAt),
          closesAt: records.round.closesAt === null ? null : new Date(records.round.closesAt),
        }
      : undefined,
  };
}
