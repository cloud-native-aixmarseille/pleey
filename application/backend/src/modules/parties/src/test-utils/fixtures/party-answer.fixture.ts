import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { PartyRoundState, PartyRuntimePhase, PartyStatus } from '@pleey/domain/party';
import type { PartyAnswerFacts } from '../../domain/player/services/party-answer-policy.js';
import type { PartyStageCatalogEntry } from '../../domain/types/shared/entities/party-stage-catalog-entry.js';

export class PartyAnswerFixture {
  stage(overrides: Partial<PartyStageCatalogEntry> = {}): PartyStageCatalogEntry {
    return {
      id: backendTestIdentifiers.partyStage(1),
      stagePosition: 0,
      text: 'Choose a correct answer',
      points: 1000,
      timeLimitSeconds: 10,
      actions: [
        { id: backendTestIdentifiers.partyAction(1), text: 'A', isCorrect: true },
        { id: backendTestIdentifiers.partyAction(2), text: 'B', isCorrect: false },
        { id: backendTestIdentifiers.partyAction(3), text: 'C', isCorrect: true },
      ],
      ...overrides,
    };
  }

  facts(overrides: Partial<PartyAnswerFacts> = {}): PartyAnswerFacts {
    return {
      partyStatus: PartyStatus.ACTIVE,
      partyPhase: PartyRuntimePhase.STAGE,
      roundState: PartyRoundState.OPEN,
      openedAtMs: 10_000,
      closesAtMs: 20_000,
      nowMs: 10_000,
      alreadyAnswered: false,
      allowOptionChange: true,
      scoringExcluded: false,
      ...overrides,
    };
  }
}
