import {
  PartyAnswerOutcome,
  PartyHostAction,
  PartyRoundState,
  PartyRuntimePhase,
  PartyStatus,
} from '@pleey/domain/party';
import { PartyCommandNotAvailableError } from '../../errors/index.js';
import { LifecycleRejection } from '../../lifecycle/enums/lifecycle-rejection.js';
import { PartyTransferState } from '../../lifecycle/enums/party-transfer-state.js';
import type { PartyRuntimeContext } from '../../shared/entities/party-runtime-context.js';
import {
  HostPartyLifecyclePolicy,
  type HostPartyLifecycleState,
  type HostPartyStageReference,
} from './host-party-lifecycle-policy.js';

export enum HostRoundChangeKind {
  KEEP = 'keep',
  CREATE = 'create',
  RETIME = 'retime',
  CLEAR = 'clear',
}

export interface PartyRoundTiming {
  readonly state: PartyRoundState.READING | PartyRoundState.OPEN;
  readonly readingEndsAtMs: number | null;
  readonly readingRemainingMs: number;
  readonly openedAtMs: number | null;
  readonly closesAtMs: number | null;
  readonly remainingMs: number | null;
}

type HostRoundChange =
  | { readonly kind: HostRoundChangeKind.KEEP | HostRoundChangeKind.CLEAR }
  | { readonly kind: HostRoundChangeKind.RETIME; readonly timing: PartyRoundTiming }
  | {
      readonly kind: HostRoundChangeKind.CREATE;
      readonly stageId: string;
      readonly stagePosition: number;
      readonly timing: PartyRoundTiming;
    };

interface HostPartyCommandDecision {
  readonly status: PartyStatus;
  readonly phase: PartyRuntimePhase;
  readonly round: HostRoundChange;
  readonly excludeScoringFromStage: number | null;
  readonly closeRoundOutcome: PartyAnswerOutcome.UNANSWERED | PartyAnswerOutcome.VOID | null;
  readonly finishParticipants: boolean;
}

/** Decides durable round effects from the same lifecycle rules used by host permissions. */
export class HostPartyCommandPolicy {
  constructor(private readonly lifecycle: HostPartyLifecyclePolicy) {}

  assertRound(actual: string | null, expected: string | null): void {
    if (actual !== expected) throw new PartyCommandNotAvailableError({ reason: 'roundChanged' });
  }

  decide(
    state: HostPartyLifecycleState & { readonly nowEpochMs: number },
    input: {
      readonly action: PartyHostAction;
      readonly stages: readonly HostPartyStageReference[];
      readonly roundState: PartyRoundState | null;
      readonly handover?: { readonly state: string; readonly resumeAfterMs: number | null } | null;
    },
  ): HostPartyCommandDecision {
    if (
      input.handover?.state === PartyTransferState.TRANSFERRED ||
      (input.handover?.state === PartyTransferState.ACTIVE && input.handover.resumeAfterMs !== null)
    )
      throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.HANDOVER_PENDING });
    const transition = this.transition(state, input.action, input.stages);
    const lifecycle = transition.runtime?.lifecycle;
    if (!lifecycle) throw new PartyCommandNotAvailableError({ reason: 'lifecycleUnavailable' });
    const rewinds = [PartyHostAction.RESTART, PartyHostAction.REWIND_STAGE, PartyHostAction.REWIND_PARTY].includes(
      input.action,
    );
    const creates = [
      PartyHostAction.START,
      PartyHostAction.ADVANCE,
      PartyHostAction.RESTART,
      PartyHostAction.REWIND_STAGE,
    ].includes(input.action);
    let round: HostRoundChange = { kind: HostRoundChangeKind.KEEP };
    if (lifecycle.phase === PartyRuntimePhase.LOBBY) round = { kind: HostRoundChangeKind.CLEAR };
    else if (lifecycle.phase === PartyRuntimePhase.STAGE) {
      const timing = this.timing(lifecycle, transition.status, state.nowEpochMs);
      if (creates)
        round = {
          kind: HostRoundChangeKind.CREATE,
          stageId: lifecycle.stageId,
          stagePosition: lifecycle.stagePosition,
          timing,
        };
      else if ([PartyHostAction.PAUSE, PartyHostAction.RESUME].includes(input.action))
        round = { kind: HostRoundChangeKind.RETIME, timing };
    }
    const closes =
      input.roundState !== null &&
      [PartyRoundState.READING, PartyRoundState.OPEN].includes(input.roundState) &&
      (round.kind === HostRoundChangeKind.CREATE ||
        round.kind === HostRoundChangeKind.CLEAR ||
        input.action === PartyHostAction.REVEAL ||
        transition.status === PartyStatus.ENDED);
    return {
      status: transition.status,
      phase: lifecycle.phase,
      round,
      excludeScoringFromStage: rewinds ? (lifecycle.stagePosition ?? 0) : null,
      closeRoundOutcome: closes ? (rewinds ? PartyAnswerOutcome.VOID : PartyAnswerOutcome.UNANSWERED) : null,
      finishParticipants: transition.status === PartyStatus.ENDED,
    };
  }

  private transition(
    state: HostPartyLifecycleState,
    action: PartyHostAction,
    stages: readonly HostPartyStageReference[],
  ) {
    const position = state.runtime?.lifecycle.stagePosition;
    switch (action) {
      case PartyHostAction.START:
        return this.lifecycle.start(state, { firstStage: stages[0] ?? null, totalStages: stages.length });
      case PartyHostAction.ADVANCE:
        return this.lifecycle.advanceStage(state, { nextStage: stages[(position ?? -1) + 1] ?? null });
      case PartyHostAction.RESTART:
        return this.lifecycle.restartStage(state);
      case PartyHostAction.REWIND_STAGE:
        return this.lifecycle.rewindStage(state, { previousStage: stages[(position ?? 0) - 1] ?? null });
      case PartyHostAction.REWIND_PARTY:
        return this.lifecycle.rewindParty(state);
      case PartyHostAction.PAUSE:
        return this.lifecycle.pause(state);
      case PartyHostAction.RESUME:
        return this.lifecycle.resume(state);
      case PartyHostAction.REVEAL:
        return this.lifecycle.revealStageResult(state);
      case PartyHostAction.END:
        return this.lifecycle.endParty(state);
    }
  }

  private timing(
    lifecycle: Extract<PartyRuntimeContext['lifecycle'], { phase: PartyRuntimePhase.STAGE }>,
    status: PartyStatus,
    now: number,
  ): PartyRoundTiming {
    const reading = (lifecycle.reading?.remainingDurationMs ?? 0) > 0;
    return {
      state: reading ? PartyRoundState.READING : PartyRoundState.OPEN,
      readingEndsAtMs: lifecycle.reading?.endsAtEpochMs ?? null,
      readingRemainingMs: lifecycle.reading?.remainingDurationMs ?? 0,
      openedAtMs: status === PartyStatus.PAUSED || reading ? null : now,
      closesAtMs: lifecycle.stageEndsAtEpochMs,
      remainingMs: lifecycle.stageRemainingDurationMs,
    };
  }
}
