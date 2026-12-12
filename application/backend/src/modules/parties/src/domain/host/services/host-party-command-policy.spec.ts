import {
  PartyAnswerOutcome,
  PartyHostAction,
  PartyRoundState,
  PartyRuntimePhase,
  PartyStatus,
} from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { PartyLifecycleFixture } from '../../../test-utils/fixtures/party-lifecycle.fixture.js';
import { PartyTransferState } from '../../lifecycle/enums/party-transfer-state.js';
import { HostPartyCommandPolicy, HostRoundChangeKind } from './host-party-command-policy.js';
import { HostPartyLifecyclePolicy } from './host-party-lifecycle-policy.js';

describe('HostPartyCommandPolicy', () => {
  const fixture = new PartyLifecycleFixture();
  const policy = new HostPartyCommandPolicy(new HostPartyLifecyclePolicy());

  it('prevents host progression from bypassing the reattachment window', () => {
    // Arrange
    const state = fixture.hostState({ status: PartyStatus.PAUSED });
    const input = { action: PartyHostAction.RESUME, stages: fixture.stages(), roundState: PartyRoundState.OPEN };
    // Act + Assert
    expect(() =>
      policy.decide(state, { ...input, handover: { state: PartyTransferState.ACTIVE, resumeAfterMs: 2000 } }),
    ).toThrow();
    expect(
      policy.decide(state, { ...input, handover: { state: PartyTransferState.ACTIVE, resumeAfterMs: null } }).status,
    ).toBe(PartyStatus.ACTIVE);
  });

  it.each([
    { action: PartyHostAction.RESTART, from: 1, kind: HostRoundChangeKind.CREATE },
    { action: PartyHostAction.REWIND_STAGE, from: 0, kind: HostRoundChangeKind.CREATE },
    { action: PartyHostAction.REWIND_PARTY, from: 0, kind: HostRoundChangeKind.CLEAR },
  ])('$action excludes replaced scoring and voids unanswered participants', ({ action, from, kind }) => {
    // Arrange
    const state = fixture.hostState({
      runtime: fixture.stageRuntime({ stagePosition: 1, stageId: fixture.stages()[1].id }),
    });
    // Act
    const decision = policy.decide(state, { action, stages: fixture.stages(), roundState: PartyRoundState.OPEN });
    // Assert
    expect(decision).toMatchObject({
      excludeScoringFromStage: from,
      closeRoundOutcome: PartyAnswerOutcome.VOID,
      round: { kind },
      finishParticipants: false,
    });
  });

  it.each([PartyHostAction.REVEAL, PartyHostAction.END])('%s retains scoring and records missing answers', (action) => {
    // Arrange + Act
    const decision = policy.decide(fixture.hostState(), {
      action,
      stages: fixture.stages(),
      roundState: PartyRoundState.READING,
    });
    // Assert
    expect(decision).toMatchObject({
      excludeScoringFromStage: null,
      closeRoundOutcome: PartyAnswerOutcome.UNANSWERED,
      finishParticipants: action === PartyHostAction.END,
    });
  });

  it('does not rewrite settled round outcomes when replaying a stage', () => {
    // Arrange + Act
    const decision = policy.decide(fixture.hostState({ runtime: fixture.resultRuntime() }), {
      action: PartyHostAction.RESTART,
      stages: fixture.stages(),
      roundState: PartyRoundState.CLOSED,
    });
    // Assert
    expect(decision).toMatchObject({
      excludeScoringFromStage: 0,
      closeRoundOutcome: null,
      round: { kind: HostRoundChangeKind.CREATE },
    });
  });

  it('finishes participants when advancing past the final result', () => {
    // Arrange + Act
    const decision = policy.decide(fixture.hostState({ runtime: fixture.resultRuntime({ stagePosition: 2 }) }), {
      action: PartyHostAction.ADVANCE,
      stages: fixture.stages(),
      roundState: PartyRoundState.CLOSED,
    });
    // Assert
    expect(decision).toEqual({
      status: PartyStatus.ENDED,
      phase: PartyRuntimePhase.ENDED,
      round: { kind: HostRoundChangeKind.KEEP },
      excludeScoringFromStage: null,
      closeRoundOutcome: null,
      finishParticipants: true,
    });
  });

  it('preserves reading and answer time while paused without opening a new answer window', () => {
    // Arrange
    const runtime = fixture.stageRuntime({
      reading: { endsAtEpochMs: 102_000, remainingDurationMs: 3_000 },
      stageEndsAtEpochMs: 122_000,
    });
    // Act
    const decision = policy.decide(fixture.hostState({ runtime }), {
      action: PartyHostAction.PAUSE,
      stages: fixture.stages(),
      roundState: PartyRoundState.READING,
    });
    // Assert
    expect(decision.round).toEqual({
      kind: HostRoundChangeKind.RETIME,
      timing: {
        state: PartyRoundState.READING,
        readingEndsAtMs: null,
        readingRemainingMs: 2_000,
        openedAtMs: null,
        closesAtMs: null,
        remainingMs: 20_000,
      },
    });
  });
});
