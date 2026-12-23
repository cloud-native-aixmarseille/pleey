import type { AcceptedPartyAnswer, PartyProjection } from '@pleey/backend-parties/application';
import { PartyProjectionPolicy } from '@pleey/backend-parties/domain';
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
  constructor(private readonly policy: PartyProjectionPolicy) {}

  replace(state: PartyRoomState, projection: PartyProjection, media: PartyMediaState): void {
    const current = projection.runtime.lifecycle;
    const view = this.policy.project(projection);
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
      question: view.question,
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
    const options = view.options;
    for (const [index, action] of options.entries()) {
      const values = { id: action.id, text: action.text, booleanValue: action.booleanValue };
      const existing = state.common.options[index];
      if (existing?.id === action.id) Object.assign(existing, values);
      else state.common.options[index] = new PartyOptionState(values);
    }
    if (state.common.options.length > options.length) state.common.options.length = options.length;
    for (const [index, values] of view.revealedOptions.entries()) {
      const existing = state.common.revealedOptions[index];
      if (existing?.id === values.id) Object.assign(existing, values);
      else state.common.revealedOptions[index] = new PartyRevealedOptionState(values);
    }
    if (state.common.revealedOptions.length > view.revealedOptions.length)
      state.common.revealedOptions.length = view.revealedOptions.length;
    const participantIds = new Set(projection.participants.map((participant) => participant.id));
    for (const id of state.common.participants.keys())
      if (!participantIds.has(id)) state.common.participants.delete(id);
    for (const participant of view.participants) {
      const existing = state.common.participants.get(participant.id);
      if (existing) Object.assign(existing, participant);
      else state.common.participants.set(participant.id, new PartyParticipantState(participant));
    }
    for (const personal of view.personal) {
      const own = state.personal.get(personal.participantId) ?? new PartyPersonalState();
      own.selectedActionId = personal.selectedActionId;
      own.roundExecutionId = personal.roundExecutionId;
      if (personal.result) {
        const result = own.result ?? new PartyPersonalResultState();
        Object.assign(result, personal.result);
        own.result = result;
      } else own.result = undefined;
      state.personal.set(personal.participantId, own);
    }
    state.host.passwordResetRequired = projection.passwordResetRequired;
    state.host.submittedCount = view.submittedCount;
    state.host.eligibleCount = view.eligibleCount;
    state.host.permissionsJson = JSON.stringify(view.permissions);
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
