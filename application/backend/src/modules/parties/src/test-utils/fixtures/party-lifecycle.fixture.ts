import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { PartyRoundState, PartyRuntimePhase, PartyStatus } from '@pleey/domain/party';
import type { HostPartyLifecycleState } from '../../domain/host/services/host-party-lifecycle-policy.js';
import type { PartyRuntimeContext } from '../../domain/shared/entities/party-runtime-context.js';
import type { PartyTimerFacts } from '../../domain/shared/services/party-timer-policy.js';

type StageLifecycle = Extract<PartyRuntimeContext['lifecycle'], { phase: PartyRuntimePhase.STAGE }>;
type ResultLifecycle = Extract<PartyRuntimeContext['lifecycle'], { phase: PartyRuntimePhase.RESULT }>;

export class PartyLifecycleFixture {
  stageRuntime(overrides: Partial<StageLifecycle> = {}): Extract<PartyRuntimeContext, { lifecycle: StageLifecycle }> {
    return {
      lifecycle: {
        phase: PartyRuntimePhase.STAGE,
        stageEndsAtEpochMs: 120_000,
        stageRemainingDurationMs: 20_000,
        stageId: backendTestIdentifiers.partyStage(101),
        stagePosition: 0,
        stageTimeLimitSeconds: 20,
        totalStages: 3,
        ...overrides,
      },
    };
  }

  resultRuntime(
    overrides: Partial<ResultLifecycle> = {},
  ): Extract<PartyRuntimeContext, { lifecycle: ResultLifecycle }> {
    return { lifecycle: { ...this.stageRuntime().lifecycle, phase: PartyRuntimePhase.RESULT, ...overrides } };
  }

  hostState(overrides: Partial<HostPartyLifecycleState> = {}): HostPartyLifecycleState & { nowEpochMs: number } {
    return {
      status: PartyStatus.ACTIVE,
      playerCount: 2,
      runtime: this.stageRuntime(),
      questionReadingTimeSeconds: 3,
      ...overrides,
      nowEpochMs: overrides.nowEpochMs ?? 100_000,
    };
  }

  stages() {
    return Array.from({ length: 3 }, (_, stagePosition) => ({
      id: backendTestIdentifiers.partyStage(101 + stagePosition),
      stagePosition,
      timeLimitSeconds: 20,
    }));
  }

  timerFacts(overrides: Partial<PartyTimerFacts> = {}): PartyTimerFacts {
    return {
      status: PartyStatus.ACTIVE,
      phase: PartyRuntimePhase.STAGE,
      roundState: PartyRoundState.OPEN,
      nowMs: 20_000,
      readingEndsAtMs: null,
      closesAtMs: 20_000,
      allowOptionChangeAfterVoting: false,
      admittedCount: 2,
      answeredCount: 2,
      ...overrides,
    };
  }
}
