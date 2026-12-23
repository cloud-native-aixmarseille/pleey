import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PartyRuntimePhase } from '../../../../../domains/game/party/shared/entities/party-runtime-context';
import { PartyFixtureFactory } from '../../../../../test-utils/fixtures/party-fixture-factory';
import { PartyScoreboardFixtureFactory } from '../../../../../test-utils/fixtures/party-scoreboard-fixture-factory';
import { usePartyStageScoreboardSnapshot } from './use-party-stage-scoreboard-snapshot';

describe('usePartyStageScoreboardSnapshot', () => {
  it('can show earned points after a result reload without a previously observed question', () => {
    // Arrange
    const result = new PartyScoreboardFixtureFactory().createObservation({
      phase: PartyRuntimePhase.RESULT,
      players: [
        new PartyFixtureFactory().createObservationPlayer({
          totalScore: 1500,
          previousTotalScore: 900,
          correctStages: 2,
          previousCorrectStages: 1,
        }),
      ],
    });
    // Act
    const first = renderHook(() => usePartyStageScoreboardSnapshot(result));
    const baseline = first.result.current.previousPlayers;
    first.unmount();
    const remounted = renderHook(() => usePartyStageScoreboardSnapshot(result));
    // Assert
    expect(remounted.result.current.previousPlayers).toEqual(baseline);
    expect(baseline?.[0]).toMatchObject({ totalScore: 900, correctStages: 1 });
  });
});
