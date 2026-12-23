import { PartyParticipantStatus, PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';
export class PartyVisibilityPolicy {
  allowsCapturedAsset(hosting: boolean, participation: readonly PartyParticipantStatus[]): boolean {
    return (
      hosting ||
      participation.some(
        (status) => status === PartyParticipantStatus.ADMITTED || status === PartyParticipantStatus.FINISHED,
      )
    );
  }

  decide(phase: string, roundState: string | null) {
    const reveal =
      (phase === PartyRuntimePhase.RESULT || phase === PartyRuntimePhase.ENDED) &&
      (roundState === PartyRoundState.CLOSED || roundState === PartyRoundState.INTERRUPTED);
    return {
      question: phase === PartyRuntimePhase.STAGE || reveal,
      options: (phase === PartyRuntimePhase.STAGE && roundState === PartyRoundState.OPEN) || reveal,
      results: reveal,
    };
  }
}
