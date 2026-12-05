import { PartyAnswerOutcome, PartyRoundState, PartyRuntimePhase, PartyStatus } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { PartyRecoveryPolicy } from './party-recovery-policy.js';

describe('PartyRecoveryPolicy', () => {
  const policy = new PartyRecoveryPolicy();
  it.each([PartyRoundState.READING, PartyRoundState.OPEN])(
    'excludes an interrupted %s round and waits for the host',
    (state) => {
      // Arrange + Act + Assert
      expect(policy.decide(false, state)).toEqual({
        status: PartyStatus.PAUSED,
        phase: PartyRuntimePhase.RESULT,
        round: { state: PartyRoundState.INTERRUPTED, scoringExcluded: true, outcome: PartyAnswerOutcome.VOID },
      });
    },
  );
  it.each([PartyRoundState.CLOSED, PartyRoundState.INTERRUPTED])(
    'preserves settled %s scoring and waits for the host',
    (state) => {
      // Arrange + Act + Assert
      expect(policy.decide(false, state)).toEqual({
        status: PartyStatus.PAUSED,
        phase: PartyRuntimePhase.RESULT,
        round: null,
      });
    },
  );
  it.each([
    { ended: true, state: PartyRoundState.CLOSED },
    { ended: false, state: null },
  ])('does not restart an ended or unstarted party: $ended / $state', ({ ended, state }) => {
    // Arrange + Act + Assert
    expect(policy.decide(ended, state)).toBeNull();
  });
});
