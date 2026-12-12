import { createHash } from 'node:crypto';
import { isDomainError, OperationalError } from '@pleey/backend-primitives/errors';
import { PartyCommandKind, type PartyRoundState, type PartyRuntimePhase, type PartyStatus } from '@pleey/domain/party';
import { PartyCommandNotAvailableError } from '../../../domain/errors/party-command-not-available.error.js';
import { PartyAnswerPolicy } from '../../../domain/player/services/party-answer-policy.js';
import {
  type ParticipantControllerFacts,
  PartyCommandControl,
  PartyCommandPolicy,
  type PartyControllerFacts,
} from '../../../domain/shared/services/party-command-policy.js';
import type { PartyStageCatalogEntry } from '../../../domain/types/shared/entities/party-stage-catalog-entry.js';
import type { AcceptedPartyAnswer, PartyAnswerReceipt, SubmitPartyAnswer } from '../ports/party-answer-persistence.js';

interface AnswerReceiptRecord {
  readonly partyId: string;
  readonly actorScope: string;
  readonly commandId: string;
  readonly payloadHash: string;
  readonly outcome: PartyAnswerReceipt;
}
interface AcceptedScore extends ReturnType<PartyAnswerPolicy['evaluate']> {
  readonly partyId: string;
  readonly participantId: string;
  readonly roundExecutionId: string;
  readonly selectedActionId: string;
}
export interface PartyAnswerBatchFacts {
  readonly party: PartyControllerFacts & {
    readonly id: string;
    readonly status: PartyStatus;
    readonly phase: PartyRuntimePhase;
    readonly currentRoundExecutionId: string | null;
    readonly revision: number;
    readonly allowOptionChange: boolean;
  };
  readonly sessionUsers: ReadonlyMap<string, string>;
  readonly participants: readonly (ParticipantControllerFacts & { readonly activePlayerClaim: boolean })[];
  readonly receipts: readonly AnswerReceiptRecord[];
  readonly round?: {
    readonly id: string;
    readonly stageId: string;
    readonly state: PartyRoundState;
    readonly scoringExcluded: boolean;
    readonly openedAt: Date | null;
    readonly closesAt: Date | null;
  };
  readonly previousScores: readonly { readonly participantId: string; readonly selectedActionId: string | null }[];
  readonly nowMs: number;
}

/** Decides the ordered batch from one locked snapshot, without issuing database operations. */
export class PartyAnswerBatch {
  constructor(
    private readonly policy: PartyAnswerPolicy,
    private readonly commands: PartyCommandPolicy,
  ) {}
  decide(
    inputs: readonly SubmitPartyAnswer[],
    playedStage: PartyStageCatalogEntry | undefined,
    facts: PartyAnswerBatchFacts,
  ) {
    const { party, sessionUsers, participants, receipts, round, previousScores, nowMs } = facts;
    const participantsById = new Map(participants.map((participant) => [participant.id, participant]));
    const receiptsByKey = new Map(
      receipts.map((receipt) => [
        `${receipt.actorScope}:${receipt.commandId}`,
        { payloadHash: receipt.payloadHash, outcome: receipt.outcome as PartyAnswerReceipt },
      ]),
    );
    const scoreByParticipant = new Map<string, { readonly selectedActionId: string | null }>(
      previousScores.map((score) => [score.participantId, score]),
    );
    const acceptedScores = new Map<string, AcceptedScore>();
    const newReceipts: AnswerReceiptRecord[] = [];
    let revision = party.revision;
    const results = inputs.map((input): PromiseSettledResult<AcceptedPartyAnswer> => {
      try {
        const actor = input.actor;
        this.commands.assertSession(sessionUsers.get(actor.sessionId), actor.userId);
        const participant = participantsById.get(actor.participantId);
        this.commands.assertRead(actor, party, participant, PartyCommandControl.CURRENT);
        const scope = this.commands.scope(actor);
        const key = `${scope}:${input.commandId}`;
        const hash = createHash('sha256')
          .update(JSON.stringify(['answer', input.roundExecutionId, input.selectedActionId]))
          .digest('hex');
        const existing = receiptsByKey.get(key);
        if (existing) {
          this.commands.assertSameCommand(existing.payloadHash, hash);
          return { status: 'fulfilled', value: { receipt: existing.outcome, replayed: true } };
        }
        this.commands.assertWrite(actor, party, participant, PartyCommandControl.CURRENT);
        if (
          !playedStage ||
          !participant?.activePlayerClaim ||
          !round ||
          party.currentRoundExecutionId !== input.roundExecutionId
        )
          throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-answer-persistence' });
        if (playedStage.id !== round.stageId) throw new OperationalError('PLAYED_CONTENT_MISMATCH');
        const previous = scoreByParticipant.get(participant.id);
        const result = this.policy.evaluate(playedStage, input.selectedActionId, {
          partyStatus: party.status,
          partyPhase: party.phase,
          roundState: round.state,
          scoringExcluded: round.scoringExcluded,
          openedAtMs: round.openedAt?.getTime() ?? null,
          closesAtMs: round.closesAt?.getTime() ?? null,
          nowMs,
          alreadyAnswered: Boolean(previous),
          allowOptionChange: party.allowOptionChange,
        });
        const receipt: PartyAnswerReceipt = {
          kind: PartyCommandKind.ANSWER,
          commandId: input.commandId,
          roundExecutionId: round.id,
          selectedActionId: input.selectedActionId,
          revision: ++revision,
        };
        receiptsByKey.set(key, { payloadHash: hash, outcome: receipt });
        newReceipts.push({
          partyId: party.id,
          actorScope: scope,
          commandId: input.commandId,
          payloadHash: hash,
          outcome: receipt,
        });
        acceptedScores.set(participant.id, {
          partyId: party.id,
          participantId: participant.id,
          roundExecutionId: round.id,
          selectedActionId: input.selectedActionId,
          ...result,
        });
        scoreByParticipant.set(participant.id, { selectedActionId: input.selectedActionId });
        return {
          status: 'fulfilled',
          value: {
            receipt,
            replayed: false,
            projection: {
              participantId: participant.id,
              previousActionId: previous?.selectedActionId ?? null,
              selectedActionId: input.selectedActionId,
              points: result.points,
              outcome: result.outcome,
            },
          },
        };
      } catch (error) {
        if (!isDomainError(error)) throw error;
        return { status: 'rejected', reason: error };
      }
    });
    return { results, revision, receipts: newReceipts, scores: [...acceptedScores.values()] };
  }
}
