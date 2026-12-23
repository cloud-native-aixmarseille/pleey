import { PartyAnswerOutcome, PartyRoundState, PartyRuntimePhase, PartyStatus } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { PartyLifecycleFixture } from '../../../test-utils/fixtures/party-lifecycle.fixture.js';
import { PartyTimerEvent } from '../entities/party-timer-event.js';
import { type PartyTimerFacts, PartyTimerPolicy } from './party-timer-policy.js';

describe('PartyTimerPolicy', () => {
  const fixture = new PartyLifecycleFixture();
  const policy = new PartyTimerPolicy();

  it.each([
    {
      name: 'early reading clock',
      event: PartyTimerEvent.OPEN,
      facts: { roundState: PartyRoundState.READING, readingEndsAtMs: 20_001 },
    },
    { name: 'paused party', event: PartyTimerEvent.CLOSE, facts: { status: PartyStatus.PAUSED } },
    { name: 'settled phase', event: PartyTimerEvent.COMPLETE, facts: { phase: PartyRuntimePhase.RESULT } },
    { name: 'settled round', event: PartyTimerEvent.CLOSE, facts: { roundState: PartyRoundState.CLOSED } },
    { name: 'early answer clock', event: PartyTimerEvent.CLOSE, facts: { closesAtMs: 20_001 } },
    { name: 'untimed clock', event: PartyTimerEvent.CLOSE, facts: { closesAtMs: null } },
    { name: 'repeated opening', event: PartyTimerEvent.OPEN, facts: { readingEndsAtMs: 19_000 } },
    { name: 'empty party', event: PartyTimerEvent.COMPLETE, facts: { admittedCount: 0, answeredCount: 0 } },
    { name: 'missing answer', event: PartyTimerEvent.COMPLETE, facts: { answeredCount: 1 } },
    { name: 'reading phase', event: PartyTimerEvent.COMPLETE, facts: { roundState: PartyRoundState.READING } },
    { name: 'timed answer changes', event: PartyTimerEvent.COMPLETE, facts: { allowOptionChangeAfterVoting: true } },
  ] satisfies { name: string; event: PartyTimerEvent; facts: Partial<PartyTimerFacts> }[])(
    'ignores $name',
    ({ event, facts }) => {
      // Arrange + Act + Assert
      expect(policy.decide(fixture.timerFacts(facts), event)).toBeNull();
    },
  );

  it('opens at the durable reading deadline even when the clock callback is late', () => {
    // Arrange + Act
    const decision = policy.decide(
      fixture.timerFacts({ roundState: PartyRoundState.READING, readingEndsAtMs: 19_000 }),
      PartyTimerEvent.OPEN,
    );
    // Assert
    expect(decision).toEqual({ state: PartyRoundState.OPEN, phase: PartyRuntimePhase.STAGE, openedAtMs: 19_000 });
  });

  it.each([
    { event: PartyTimerEvent.CLOSE, facts: {} },
    { event: PartyTimerEvent.COMPLETE, facts: { nowMs: 19_000 } },
    { event: PartyTimerEvent.COMPLETE, facts: { closesAtMs: null, allowOptionChangeAfterVoting: true } },
  ])('closes on $event with $facts', ({ event, facts }) => {
    // Arrange + Act + Assert
    expect(policy.decide(fixture.timerFacts(facts), event)).toEqual({
      state: PartyRoundState.CLOSED,
      phase: PartyRuntimePhase.RESULT,
      outcome: PartyAnswerOutcome.UNANSWERED,
    });
  });
});
