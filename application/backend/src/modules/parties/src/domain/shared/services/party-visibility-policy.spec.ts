import { PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { PartyVisibilityPolicy } from './party-visibility-policy.js';

describe('PartyVisibilityPolicy', () => {
  const policy = new PartyVisibilityPolicy();
  it.each([
    { phase: PartyRuntimePhase.RESULT, round: PartyRoundState.OPEN },
    { phase: PartyRuntimePhase.ENDED, round: PartyRoundState.READING },
    { phase: PartyRuntimePhase.RESULT, round: null },
    { phase: PartyRuntimePhase.LOBBY, round: PartyRoundState.CLOSED },
  ])('does not reveal from inconsistent or missing facts: $phase / $round', ({ phase, round }) => {
    // Arrange + Act + Assert
    expect(policy.decide(phase, round)).toEqual({ question: false, options: false, results: false });
  });
  it('allows the interrupted round to be explained after recovery', () => {
    // Arrange + Act + Assert
    expect(policy.decide(PartyRuntimePhase.RESULT, PartyRoundState.INTERRUPTED)).toEqual({
      question: true,
      options: true,
      results: true,
    });
  });
});
