import { PartyAnswerOutcome, PartyRoundState, PartyRuntimePhase, PartyStatus } from '@pleey/domain/party';
import { GameValidationFailedError } from '../../errors/index.js';
import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import type { PartyStageCatalogEntry } from '../../types/shared/entities/party-stage-catalog-entry.js';

export interface PartyAnswerFacts {
  readonly partyStatus: PartyStatus;
  readonly partyPhase: PartyRuntimePhase;
  readonly roundState: PartyRoundState;
  readonly openedAtMs: number | null;
  readonly closesAtMs: number | null;
  readonly nowMs: number;
  readonly alreadyAnswered: boolean;
  readonly allowOptionChange: boolean;
  readonly scoringExcluded: boolean;
}

export class PartyAnswerPolicy {
  evaluate(stage: PartyStageCatalogEntry, selectedActionId: string, facts: PartyAnswerFacts) {
    if (
      facts.partyStatus !== PartyStatus.ACTIVE ||
      facts.partyPhase !== PartyRuntimePhase.STAGE ||
      facts.roundState !== PartyRoundState.OPEN ||
      facts.scoringExcluded ||
      facts.openedAtMs === null ||
      facts.nowMs < facts.openedAtMs ||
      (facts.closesAtMs !== null && facts.nowMs >= facts.closesAtMs) ||
      (facts.alreadyAnswered && !facts.allowOptionChange)
    ) {
      throw new PartyCommandNotAvailableError({ operation: 'party-answer-policy' });
    }
    const selected = stage.actions.find((action) => action.id === selectedActionId);
    if (!selected) throw new GameValidationFailedError({ reason: 'actionNotFoundInPlayedStage' });
    const maximum = stage.points;
    const durationMs = (stage.timeLimitSeconds ?? 0) * 1000;
    const remainingMs = facts.closesAtMs === null ? null : Math.max(0, facts.closesAtMs - facts.nowMs);
    const speedBonusCap = Math.round(maximum * 0.2);
    const points =
      !selected.isCorrect || maximum <= 0
        ? 0
        : durationMs <= 0 || remainingMs === null
          ? maximum
          : maximum - speedBonusCap + Math.round(speedBonusCap * Math.min(1, remainingMs / durationMs));
    return {
      points,
      outcome: selected.isCorrect ? (PartyAnswerOutcome.CORRECT as const) : (PartyAnswerOutcome.INCORRECT as const),
      scoringFacts: { version: 1, maximum, durationMs, remainingMs, speedBonusShare: 0.2, acceptedAtMs: facts.nowMs },
    };
  }
}
