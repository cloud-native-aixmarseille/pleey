import {
  DatabasePartyStatus,
  parties,
  partyOwnership,
  partyParticipants,
  partyTransfers,
  roundExecutions,
} from '@pleey/backend-database/schema';
import {
  PartyCommandKind,
  PartyHostAction,
  PartyParticipantStatus,
  PartyRoundState,
  PartySettingsPolicy,
  PartyStatus,
} from '@pleey/domain/party';
import { and, count, eq, gte, sql } from 'drizzle-orm';
import type { PartyHostCommand, PartyHostPersistence } from '../../application/host/ports/party-host-persistence.js';
import { HostPartyCommandPolicy, HostRoundChangeKind } from '../../domain/host/services/host-party-command-policy.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';
import { DrizzlePlayedContent } from '../content/drizzle-played-content.js';
import { persistedPartyLifecycle } from '../runtime/persisted-party-lifecycle.js';
import { persistedRoundTiming } from '../runtime/persisted-round-timing.js';
import { recordUnansweredParticipants } from './close-round-execution.js';
import { DrizzlePartyCommandBoundary } from './drizzle-party-command-boundary.js';

export class DrizzlePartyHostPersistence implements PartyHostPersistence {
  constructor(
    private readonly commands: DrizzlePartyCommandBoundary,
    private readonly policy: HostPartyCommandPolicy,
    private readonly content: DrizzlePlayedContent,
    private readonly settings: PartySettingsPolicy,
  ) {}

  execute(input: PartyHostCommand) {
    return this.commands.execute(
      input,
      ['host', input.action, input.roundExecutionId],
      async (transaction, { party }) => {
        this.policy.assertRound(party.currentRoundExecutionId, input.roundExecutionId);
        const settings = this.settings.normalize(party.settings);
        const played =
          input.action === PartyHostAction.START
            ? await this.content.capture(transaction, party.id, settings)
            : ((
                await transaction
                  .select({ content: parties.playedContent })
                  .from(parties)
                  .where(eq(parties.id, party.id))
              )[0].content as PlayedPartyContent | null);
        const round = party.currentRoundExecutionId
          ? ((
              await transaction
                .select()
                .from(roundExecutions)
                .where(eq(roundExecutions.id, party.currentRoundExecutionId))
                .for('update')
            )[0] ?? null)
          : null;
        const [{ players }] = await transaction
          .select({ players: count() })
          .from(partyParticipants)
          .where(and(eq(partyParticipants.partyId, party.id), eq(partyParticipants.activePlayerClaim, true)));
        const {
          rows: [clock],
        } = await transaction.execute<{ now: number }>(
          sql`SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now`,
        );
        const state = {
          status: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus],
          runtime: persistedPartyLifecycle(party, round, played),
          playerCount: players,
          questionReadingTimeSeconds: settings.questionReadingTimeSeconds,
          nowEpochMs: Number(clock.now),
        };
        const [handover] = await transaction
          .select({ state: partyTransfers.state, resumeAfter: partyTransfers.resumeAfter })
          .from(partyOwnership)
          .innerJoin(partyTransfers, eq(partyTransfers.id, partyOwnership.transferId))
          .where(eq(partyOwnership.partyId, party.id));
        const decision = this.policy.decide(state, {
          handover: handover ? { state: handover.state, resumeAfterMs: handover.resumeAfter?.getTime() ?? null } : null,
          action: input.action,
          stages: (played?.stages ?? []).map((stage, stagePosition) => ({
            id: stage.id,
            stagePosition,
            timeLimitSeconds: stage.timeLimitSeconds,
          })),
          roundState: round?.state ?? null,
        });
        if (decision.excludeScoringFromStage !== null) {
          await transaction
            .update(roundExecutions)
            .set({ scoringExcluded: true })
            .where(
              and(
                eq(roundExecutions.partyId, party.id),
                gte(roundExecutions.stagePosition, decision.excludeScoringFromStage),
              ),
            );
        }
        if (round && decision.closeRoundOutcome !== null) {
          await transaction
            .update(roundExecutions)
            .set({ state: PartyRoundState.CLOSED, closedAt: sql`clock_timestamp()` })
            .where(eq(roundExecutions.id, round.id));
          await recordUnansweredParticipants(transaction, round, decision.closeRoundOutcome);
        }
        let executionId = round?.id ?? null;
        if (decision.round.kind === HostRoundChangeKind.CREATE) {
          const [created] = await transaction
            .insert(roundExecutions)
            .values({
              partyId: party.id,
              stageId: decision.round.stageId,
              stagePosition: decision.round.stagePosition,
              ...persistedRoundTiming(decision.round.timing),
            })
            .returning({ id: roundExecutions.id });
          executionId = created.id;
        } else if (round && decision.round.kind === HostRoundChangeKind.RETIME) {
          await transaction
            .update(roundExecutions)
            .set(persistedRoundTiming(decision.round.timing))
            .where(eq(roundExecutions.id, round.id));
        } else if (decision.round.kind === HostRoundChangeKind.CLEAR) executionId = null;
        await transaction
          .update(parties)
          .set({
            status: DatabasePartyStatus[decision.status],
            phase: decision.phase,
            currentRoundExecutionId: executionId,
            ...(decision.status === PartyStatus.ENDED ? { endedAt: sql`clock_timestamp()` } : {}),
          })
          .where(eq(parties.id, party.id));
        if (decision.finishParticipants) {
          await transaction
            .update(partyParticipants)
            .set({
              activePlayerClaim: false,
              status: PartyParticipantStatus.FINISHED,
              controllerId: null,
              controllerGeneration: sql`${partyParticipants.controllerGeneration} + 1`,
            })
            .where(
              and(
                eq(partyParticipants.partyId, party.id),
                eq(partyParticipants.status, PartyParticipantStatus.ADMITTED),
              ),
            );
        }
        return {
          receipt: {
            kind: PartyCommandKind.HOST as const,
            commandId: input.commandId,
            roundExecutionId: executionId,
            revision: party.revision + 1,
          },
          projection: undefined,
        };
      },
      input.action === PartyHostAction.START
        ? (transaction) => this.content.lockForStart(transaction, input.authority.partyId, input.actor.userId)
        : undefined,
    );
  }
}
