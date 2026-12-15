import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  partyCommandReceipts,
  partyOwnership,
  partyParticipants,
  roundExecutions,
  scores,
} from '@pleey/backend-database/schema';
import { sql } from 'drizzle-orm';
import type { PartyAnswerBatchFacts } from '../../application/player/services/party-answer-batch.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import {
  checkedAuthorityTime,
  type LockedAuthority,
  lockedAuthorityColumns,
} from '../ownership/lock-party-authority.js';

type BatchRecords = Pick<PartyAnswerBatchFacts, 'participants' | 'receipts' | 'previousScores' | 'round' | 'nowMs'>;
type RoundRecord = NonNullable<PartyAnswerBatchFacts['round']>;
type AnswerRecords = Omit<BatchRecords, 'round' | 'nowMs'> & {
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
  authority: PartyAuthority,
  roundId: string | null,
  participantIds: readonly string[],
  commandIds: readonly string[],
): Promise<BatchRecords> {
  const { partyId } = authority;
  // Materialize the facts before sampling the clock so a wait on any participant
  // or round counts against the deadline. The ownership row is already locked.
  const {
    rows: [records],
  } = await transaction.execute<AnswerRecords & LockedAuthority>(sql`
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
    ), facts AS MATERIALIZED (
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
          WHERE round_execution_id = ${roundId} AND participant_id = ANY(${sql.param(participantIds)}::uuid[])) AS "previousScores"
    )
    SELECT facts.*, ${lockedAuthorityColumns}
    FROM facts CROSS JOIN ${partyOwnership} WHERE party_id = ${partyId}`);
  return {
    nowMs: checkedAuthorityTime(records, authority),
    participants: records.participants,
    receipts: records.receipts,
    previousScores: records.previousScores,
    round: records.round
      ? {
          ...records.round,
          openedAt: records.round.openedAt === null ? null : new Date(records.round.openedAt),
          closesAt: records.round.closesAt === null ? null : new Date(records.round.closesAt),
        }
      : undefined,
  };
}
