import { PartyAnswerOutcome, PartyRoundState, PartyRuntimePhase, PartyStatus } from '@pleey/domain/party';

export class PartyRecoveryPolicy {
  decide(ended: boolean, roundState: PartyRoundState | null) {
    if (ended || roundState === null) return null;
    const interrupted = roundState === PartyRoundState.OPEN || roundState === PartyRoundState.READING;
    return {
      status: PartyStatus.PAUSED,
      phase: PartyRuntimePhase.RESULT,
      round: interrupted
        ? ({
            state: PartyRoundState.INTERRUPTED,
            scoringExcluded: true,
            outcome: PartyAnswerOutcome.VOID,
          } as const)
        : null,
    } as const;
  }
}
