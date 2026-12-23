import { PartyAnswerOutcome, PartyRoundState, PartyRuntimePhase, PartyStatus } from '@pleey/domain/party';
import { PartyTimerEvent } from '../entities/party-timer-event.js';

export interface PartyTimerFacts {
  readonly status: PartyStatus;
  readonly phase: PartyRuntimePhase;
  readonly roundState: PartyRoundState;
  readonly nowMs: number;
  readonly readingEndsAtMs: number | null;
  readonly closesAtMs: number | null;
  readonly allowOptionChangeAfterVoting: boolean;
  readonly admittedCount: number;
  readonly answeredCount: number;
}

type PartyTimerDecision =
  | { readonly state: PartyRoundState.OPEN; readonly phase: PartyRuntimePhase.STAGE; readonly openedAtMs: number }
  | {
      readonly state: PartyRoundState.CLOSED;
      readonly phase: PartyRuntimePhase.RESULT;
      readonly outcome: PartyAnswerOutcome.UNANSWERED;
    };

export class PartyTimerPolicy {
  decide(facts: PartyTimerFacts, event: PartyTimerEvent): PartyTimerDecision | null {
    if (facts.status !== PartyStatus.ACTIVE || facts.phase !== PartyRuntimePhase.STAGE) return null;
    if (event === PartyTimerEvent.OPEN) {
      return facts.roundState === PartyRoundState.READING &&
        facts.readingEndsAtMs !== null &&
        facts.nowMs >= facts.readingEndsAtMs
        ? { state: PartyRoundState.OPEN, phase: PartyRuntimePhase.STAGE, openedAtMs: facts.readingEndsAtMs }
        : null;
    }
    if (![PartyRoundState.READING, PartyRoundState.OPEN].includes(facts.roundState)) return null;
    if (event === PartyTimerEvent.COMPLETE) {
      if (
        facts.roundState !== PartyRoundState.OPEN ||
        facts.admittedCount === 0 ||
        facts.answeredCount !== facts.admittedCount ||
        (facts.closesAtMs !== null && facts.allowOptionChangeAfterVoting)
      )
        return null;
    } else if (facts.closesAtMs === null || facts.nowMs < facts.closesAtMs) return null;
    return { state: PartyRoundState.CLOSED, phase: PartyRuntimePhase.RESULT, outcome: PartyAnswerOutcome.UNANSWERED };
  }
}
