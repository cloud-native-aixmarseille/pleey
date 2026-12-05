import type { AcceptedPartyAnswer, PartyProjection } from '@pleey/backend-parties/application';
import { HostPartyLifecyclePolicy, PartyVisibilityPolicy } from '@pleey/backend-parties/domain';
import { PartyAnswerOutcome, PartyParticipantStatus, PartyRoundState } from '@pleey/domain/party';
import type { PartyMediaState } from './party-media-projection.js';
import {
  PartyOptionState,
  PartyParticipantState,
  PartyPersonalResultState,
  PartyPersonalState,
  PartyRevealedOptionState,
  type PartyRoomState,
} from './party-room-state.js';

export class PartyStateProjector {
  constructor(
    private readonly lifecycle: HostPartyLifecyclePolicy,
    private readonly visibility: PartyVisibilityPolicy,
  ) {}

  replace(state: PartyRoomState, projection: PartyProjection, media: PartyMediaState): void {
    const current = projection.runtime.lifecycle;
    const stage = projection.content?.stages.find((stage) => stage.id === current.stageId);
    const visible = this.visibility.decide(current.phase, projection.round?.state ?? null);
    Object.assign(state.common, {
      partyId: projection.partyId,
      pin: projection.pin,
      title: projection.title,
      hostName: projection.hostName,
      hostAvatarUri: projection.hostAvatarUri,
      gameType: projection.gameType,
      stageId: current.stageId ?? '',
      isPrivate: projection.isPrivate,
      status: projection.status,
      revision: projection.revision,
      phase: current.phase,
      roundExecutionId: projection.round?.id ?? '',
      roundState: projection.round?.state ?? '',
      stagePosition: current.stagePosition ?? -1,
      totalStages: projection.stageCount,
      question: visible.question ? (stage?.text ?? '') : '',
      ...media,
      readingEndsAtMs: current.reading?.endsAtEpochMs ?? 0,
      readingRemainingMs: current.reading?.remainingDurationMs ?? 0,
      endsAtMs: current.stageEndsAtEpochMs ?? 0,
      remainingMs: current.stageRemainingDurationMs ?? 0,
      timeLimitSeconds: current.stageTimeLimitSeconds ?? 0,
      serverTimeMs: projection.databaseTimeMs,
      scoringExcluded: projection.round?.scoringExcluded ?? false,
      settingsJson: JSON.stringify(projection.settings),
      themeJson: JSON.stringify(projection.themeDocument),
    });
    const options = visible.options ? (stage?.actions ?? []) : [];
    for (const [index, action] of options.entries()) {
      const values = { id: action.id, text: action.text, booleanValue: action.booleanValue };
      const existing = state.common.options[index];
      if (existing?.id === action.id) Object.assign(existing, values);
      else state.common.options[index] = new PartyOptionState(values);
    }
    if (state.common.options.length > options.length) state.common.options.length = options.length;
    if (visible.results && stage) {
      const selections = new Map<string, number>();
      for (const answer of projection.answers) {
        if (answer.selectedActionId)
          selections.set(answer.selectedActionId, (selections.get(answer.selectedActionId) ?? 0) + 1);
      }
      const count = [...selections.values()].reduce((total, count) => total + count, 0);
      for (const [index, action] of stage.actions.entries()) {
        const values = {
          id: action.id,
          correct: action.isCorrect,
          points: action.isCorrect ? stage.points : 0,
          count: selections.get(action.id) ?? 0,
          percent: count > 0 ? Math.round(((selections.get(action.id) ?? 0) / count) * 100) : 0,
        };
        const existing = state.common.revealedOptions[index];
        if (existing?.id === action.id) Object.assign(existing, values);
        else state.common.revealedOptions[index] = new PartyRevealedOptionState(values);
      }
      if (state.common.revealedOptions.length > stage.actions.length)
        state.common.revealedOptions.length = stage.actions.length;
    } else state.common.revealedOptions.length = 0;
    const participantIds = new Set(projection.participants.map((participant) => participant.id));
    for (const id of state.common.participants.keys())
      if (!participantIds.has(id)) state.common.participants.delete(id);
    const answers = new Map(projection.answers.map((answer) => [answer.participantId, answer]));
    for (const participant of projection.participants) {
      const answer = answers.get(participant.id);
      const scored =
        visible.results && projection.round?.state === PartyRoundState.CLOSED && !projection.round.scoringExcluded;
      const values = {
        ...participant,
        previousTotalScore: participant.totalScore - (scored ? (answer?.points ?? 0) : 0),
        previousCorrectStages:
          participant.correctStages - (scored && answer?.outcome === PartyAnswerOutcome.CORRECT ? 1 : 0),
      };
      const existing = state.common.participants.get(participant.id);
      if (existing) Object.assign(existing, values);
      else state.common.participants.set(participant.id, new PartyParticipantState(values));
    }
    for (const participant of projection.participants) {
      const own = state.personal.get(participant.id) ?? new PartyPersonalState();
      const answer = answers.get(participant.id);
      own.selectedActionId = answer?.selectedActionId ?? '';
      own.roundExecutionId = projection.round?.id ?? '';
      if (visible.results && answer) {
        const result = own.result ?? new PartyPersonalResultState();
        Object.assign(result, {
          points: projection.round?.scoringExcluded ? 0 : answer.points,
          outcome: answer.outcome,
          excluded: projection.round?.scoringExcluded ?? false,
        });
        own.result = result;
      } else own.result = undefined;
      state.personal.set(participant.id, own);
    }
    state.host.passwordResetRequired = projection.passwordResetRequired;
    state.host.submittedCount = projection.answers.filter((answer) => answer.selectedActionId !== null).length;
    state.host.eligibleCount = projection.participants.filter(
      (participant) => participant.status === PartyParticipantStatus.ADMITTED,
    ).length;
    state.host.permissionsJson = JSON.stringify(
      this.lifecycle.permissions({
        status: projection.status,
        runtime: projection.runtime,
        stageCount: projection.stageCount,
        playerCount: state.host.eligibleCount,
        questionReadingTimeSeconds: projection.settings.questionReadingTimeSeconds,
      }),
    );
  }

  acceptAnswer(state: PartyRoomState, answer: AcceptedPartyAnswer): void {
    if (!answer.projection) return;
    const own = state.personal.get(answer.projection.participantId);
    if (!own || state.common.roundExecutionId !== answer.receipt.roundExecutionId)
      throw new Error('PARTY_PROJECTION_MISMATCH');
    own.selectedActionId = answer.receipt.selectedActionId;
    own.roundExecutionId = answer.receipt.roundExecutionId;
    state.common.revision = answer.receipt.revision;
    if (answer.projection.previousActionId === null) state.host.submittedCount++;
    // Scoring stays solely in persistence until an authorized reveal reloads the projection.
  }
}
