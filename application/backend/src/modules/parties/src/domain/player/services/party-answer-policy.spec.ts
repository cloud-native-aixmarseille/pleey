import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { GameErrorCode } from '@pleey/domain/errors';
import { PartyRoundState, PartyRuntimePhase, PartyStatus } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { PartyAnswerFixture } from '../../../test-utils/fixtures/party-answer.fixture.js';
import { type PartyAnswerFacts, PartyAnswerPolicy } from './party-answer-policy.js';

const fixtures = new PartyAnswerFixture();

describe('PartyAnswerPolicy', () => {
  it.each([
    { points: 1000, nowMs: 10_000, action: 1, expected: 1000 },
    { points: 1000, nowMs: 15_000, action: 3, expected: 900 },
    { points: 1000, nowMs: 19_999, action: 1, expected: 800 },
    { points: 1000, nowMs: 15_000, action: 2, expected: 0 },
    { points: 0, nowMs: 15_000, action: 1, expected: 0 },
    { points: 1, nowMs: 19_999, action: 1, expected: 1 },
    { points: 3, nowMs: 15_000, action: 1, expected: 3 },
    { points: 3, nowMs: 15_001, action: 1, expected: 2 },
  ])(
    'awards $expected for action $action on a $points-point stage at $nowMs ms',
    ({ points, nowMs, action, expected }) => {
      // Arrange
      const policy = new PartyAnswerPolicy();
      const stage = fixtures.stage({ points });
      // Act
      const result = policy.evaluate(stage, backendTestIdentifiers.partyAction(action), fixtures.facts({ nowMs }));
      // Assert
      expect(result.points).toBe(expected);
    },
  );

  it.each<Partial<PartyAnswerFacts>>([
    { nowMs: 20_000 },
    { nowMs: 9_999 },
    { roundState: PartyRoundState.READING, openedAtMs: null },
    { partyStatus: PartyStatus.PAUSED },
    { partyPhase: PartyRuntimePhase.RESULT },
    { roundState: PartyRoundState.CLOSED },
    { scoringExcluded: true },
    { alreadyAnswered: true, allowOptionChange: false },
  ])('rejects an answer outside its acceptance window: %j', (facts) => {
    // Arrange
    const policy = new PartyAnswerPolicy();
    const stage = fixtures.stage();
    // Act + Assert
    expect(() => policy.evaluate(stage, stage.actions[0].id, fixtures.facts(facts))).toThrow(
      GameErrorCode.PARTY_COMMAND_NOT_AVAILABLE,
    );
  });

  it('awards full untimed points and rejects an answer absent from the played content', () => {
    // Arrange
    const policy = new PartyAnswerPolicy();
    const stage = fixtures.stage({ timeLimitSeconds: 0 });
    const facts = fixtures.facts({ closesAtMs: null, nowMs: 90_000 });
    // Act
    const result = policy.evaluate(stage, stage.actions[0].id, facts);
    // Assert
    expect(result.points).toBe(1000);
    expect(() => policy.evaluate(stage, backendTestIdentifiers.partyAction(4), facts)).toThrow(
      GameErrorCode.VALIDATION_FAILED,
    );
  });
});
