import type { Database } from '@pleey/backend-database/runtime';
import { parties, partyCommandReceipts, scores, users } from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { PartyStatus } from '@pleey/domain/party';
import { sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type {
  AcceptedPartyAnswer,
  PartyAnswerPersistence,
  SubmitPartyAnswer,
} from '../../application/player/ports/party-answer-persistence.js';
import { PartyAnswerBatch, type PartyAnswerBatchFacts } from '../../application/player/services/party-answer-batch.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import type { PartyStageCatalogEntry } from '../../domain/types/shared/entities/party-stage-catalog-entry.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { readPartyAnswerRecords } from './read-party-answer-records.js';

type AnswerPartyRow = Omit<PartyAnswerBatchFacts['party'], 'allowOptionChange' | 'status'> &
  Pick<typeof parties.$inferSelect, 'status' | 'settings'>;

/** An ordered batch shares SQL reads/commit, while every command keeps its own authority, policy and receipt. */
export class DrizzlePartyAnswerPersistence implements PartyAnswerPersistence {
  constructor(
    private readonly database: Database,
    private readonly batch: PartyAnswerBatch,
    private readonly sessionAccess: DrizzleSessionAccess,
  ) {}

  async acceptBatch(
    inputs: readonly SubmitPartyAnswer[],
    playedStage: PartyStageCatalogEntry | undefined,
  ): Promise<readonly PromiseSettledResult<AcceptedPartyAnswer>[]> {
    if (!inputs.length) return [];
    const authority = inputs[0].authority;
    if (
      inputs.some(
        (input) =>
          input.authority.partyId !== authority.partyId ||
          input.authority.workerInstanceId !== authority.workerInstanceId ||
          input.authority.generation !== authority.generation ||
          input.authority.leaseToken !== authority.leaseToken,
      )
    )
      throw new OperationalError('PARTY_BATCH_AUTHORITY_MISMATCH');
    return this.database.transaction(async (transaction) => {
      const userIds = [...new Set(inputs.map((input) => input.actor.userId))].sort();
      await transaction.execute(sql`
        SELECT id FROM ${users} WHERE id = ANY(${sql.param(userIds)}::uuid[]) ORDER BY id FOR SHARE`);
      await lockPartyAuthority(transaction, authority);
      const {
        rows: [party],
      } = await transaction.execute<AnswerPartyRow>(sql`
        SELECT id, host_id AS "hostId", host_controller_id AS "hostControllerId",
          host_controller_generation::double precision AS "hostControllerGeneration", status, phase,
          current_round_execution_id AS "currentRoundExecutionId", revision::double precision AS revision, settings
        FROM ${parties} WHERE id = ${authority.partyId} AND deleted_at IS NULL FOR UPDATE`);
      if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-answer-persistence' });
      const sessions = await this.sessionAccess.read(
        transaction,
        inputs.map((input) => input.actor.sessionId),
      );
      const records = await readPartyAnswerRecords(
        transaction,
        party.id,
        party.currentRoundExecutionId,
        [...new Set(inputs.map((input) => input.actor.participantId))],
        [...new Set(inputs.map((input) => input.commandId))],
      );
      // Time and fencing are checked after blocking reads. All inputs were admitted before this decision point.
      const nowMs = await lockPartyAuthority(transaction, authority);
      const decision = this.batch.decide(inputs, playedStage, {
        party: {
          ...party,
          status: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus],
          allowOptionChange:
            (party.settings as { allowOptionChangeAfterVoting?: boolean }).allowOptionChangeAfterVoting === true,
        },
        sessionUsers: sessions.currentUserIds(nowMs),
        ...records,
        nowMs,
      });
      if (decision.receipts.length) {
        // A bounded JSON parameter avoids constructing thousands of individual SQL fragments per burst.
        // These are already decided effects; PostgreSQL only maps and persists them atomically.
        await transaction.execute(sql`
          WITH written_scores AS (
            INSERT INTO ${scores}
              (id, party_id, participant_id, round_execution_id, selected_action_id,
               points, outcome, scoring_facts, updated_at)
            SELECT id, "partyId", "participantId", "roundExecutionId", "selectedActionId",
              points, outcome, "scoringFacts", clock_timestamp()
            FROM jsonb_to_recordset(${JSON.stringify(decision.scores.map((score) => ({ id: uuidv7(), ...score })))}::jsonb)
              AS accepted(id uuid, "partyId" uuid, "participantId" uuid, "roundExecutionId" uuid,
                "selectedActionId" uuid, points integer, outcome text, "scoringFacts" jsonb)
            ON CONFLICT (round_execution_id, participant_id) DO UPDATE
              SET selected_action_id = excluded.selected_action_id, points = excluded.points,
                outcome = excluded.outcome, scoring_facts = excluded.scoring_facts,
                updated_at = excluded.updated_at
          ), advanced_revision AS (
            UPDATE ${parties} SET revision = ${decision.revision}, updated_at = clock_timestamp()
              WHERE id = ${party.id}
          )
          INSERT INTO ${partyCommandReceipts} (party_id, actor_scope, command_id, payload_hash, outcome)
          SELECT "partyId", "actorScope", "commandId", "payloadHash", outcome
          FROM jsonb_to_recordset(${JSON.stringify(decision.receipts)}::jsonb)
            AS accepted("partyId" uuid, "actorScope" text, "commandId" uuid, "payloadHash" text, outcome jsonb)`);
      }
      return decision.results;
    });
  }
}
