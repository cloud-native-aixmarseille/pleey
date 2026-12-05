import { PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';
export class PartyVisibilityPolicy {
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
