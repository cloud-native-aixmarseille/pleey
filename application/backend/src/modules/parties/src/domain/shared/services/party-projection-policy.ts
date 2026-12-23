import { PartyAnswerOutcome, PartyParticipantStatus, PartyRoundState } from '@pleey/domain/party';
import { HostPartyLifecyclePolicy } from '../../host/services/host-party-lifecycle-policy.js';
import type { PartyProjection } from '../entities/party-projection.js';
import { PartyVisibilityPolicy } from './party-visibility-policy.js';

/** Audience and scoring interpretation stay independent of the realtime serializer. */
export class PartyProjectionPolicy {
  constructor(
    private readonly lifecycle: HostPartyLifecyclePolicy,
    private readonly visibility: PartyVisibilityPolicy,
  ) {}

  project(projection: PartyProjection) {
    const current = projection.runtime.lifecycle;
    const stage = projection.content?.stages.find((stage) => stage.id === current.stageId);
    const visible = this.visibility.decide(current.phase, projection.round?.state ?? null);
    const answers = new Map(projection.answers.map((answer) => [answer.participantId, answer]));
    const selections = new Map<string, number>();
    for (const answer of projection.answers) {
      if (answer.selectedActionId)
        selections.set(answer.selectedActionId, (selections.get(answer.selectedActionId) ?? 0) + 1);
    }
    const count = [...selections.values()].reduce((total, count) => total + count, 0);
    const scored =
      visible.results && projection.round?.state === PartyRoundState.CLOSED && !projection.round.scoringExcluded;
    const eligibleCount = projection.participants.filter(
      (participant) => participant.status === PartyParticipantStatus.ADMITTED,
    ).length;
    return {
      question: visible.question ? (stage?.text ?? '') : '',
      options: (visible.options ? (stage?.actions ?? []) : []).map(({ id, text, booleanValue }) => ({
        id,
        text,
        booleanValue,
      })),
      revealedOptions:
        visible.results && stage
          ? stage.actions.map((action) => ({
              id: action.id,
              correct: action.isCorrect,
              points: action.isCorrect ? stage.points : 0,
              count: selections.get(action.id) ?? 0,
              percent: count > 0 ? Math.round(((selections.get(action.id) ?? 0) / count) * 100) : 0,
            }))
          : [],
      participants: projection.participants.map((participant) => {
        const answer = answers.get(participant.id);
        return {
          ...participant,
          previousTotalScore: participant.totalScore - (scored ? (answer?.points ?? 0) : 0),
          previousCorrectStages:
            participant.correctStages - (scored && answer?.outcome === PartyAnswerOutcome.CORRECT ? 1 : 0),
        };
      }),
      personal: projection.participants.map((participant) => {
        const answer = answers.get(participant.id);
        return {
          participantId: participant.id,
          selectedActionId: answer?.selectedActionId ?? '',
          roundExecutionId: projection.round?.id ?? '',
          result:
            visible.results && answer
              ? {
                  points: projection.round?.scoringExcluded ? 0 : answer.points,
                  outcome: answer.outcome,
                  excluded: projection.round?.scoringExcluded ?? false,
                }
              : null,
        };
      }),
      submittedCount: projection.answers.filter((answer) => answer.selectedActionId !== null).length,
      eligibleCount,
      permissions: this.lifecycle.permissions({
        status: projection.status,
        runtime: projection.runtime,
        stageCount: projection.stageCount,
        playerCount: eligibleCount,
        questionReadingTimeSeconds: projection.settings.questionReadingTimeSeconds,
      }),
    };
  }
}
