import assert from 'node:assert/strict';
import { PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';
import { describe, expect, it } from 'vitest';
import { PartyLifecycleFixture } from '../../../test-utils/fixtures/party-lifecycle.fixture.js';
import { PartyProjectionFixture } from '../../../test-utils/fixtures/party-projection.fixture.js';
import { HostPartyLifecyclePolicy } from '../../host/services/host-party-lifecycle-policy.js';
import { PartyProjectionPolicy } from './party-projection-policy.js';
import { PartyVisibilityPolicy } from './party-visibility-policy.js';

describe('PartyProjectionPolicy', () => {
  it('hides results and correctness during an open question', () => {
    // Arrange
    const fixture = new PartyProjectionFixture();
    const projection = fixture.projection();
    assert(projection.content && projection.round);
    const policy = new PartyProjectionPolicy(new HostPartyLifecyclePolicy(), new PartyVisibilityPolicy());
    // Act
    const view = policy.project({
      ...projection,
      runtime: new PartyLifecycleFixture().stageRuntime({ stageId: projection.content.stages[0].id }),
      round: { ...projection.round, state: PartyRoundState.OPEN },
    });
    // Assert
    expect(view.revealedOptions).toEqual([]);
    expect(view.personal[0].result).toBeNull();
    expect(view.options[0]).not.toHaveProperty('isCorrect');
    expect(view.participants[0].previousTotalScore).toBe(1200);
  });

  it.each([
    { state: PartyRoundState.CLOSED, excluded: false, previous: 300, correct: 3, earned: 900 },
    { state: PartyRoundState.INTERRUPTED, excluded: true, previous: 1200, correct: 4, earned: 0 },
  ])('projects $state results without rescoring stored answers', ({ state, excluded, previous, correct, earned }) => {
    // Arrange
    const projection = new PartyProjectionFixture().projection({
      round: { id: 'round-one', state, scoringExcluded: excluded },
    });
    const policy = new PartyProjectionPolicy(new HostPartyLifecyclePolicy(), new PartyVisibilityPolicy());
    // Act
    const view = policy.project(projection);
    // Assert
    expect(view.personal[0].result).toMatchObject({ points: earned, excluded });
    expect(view.participants[0]).toMatchObject({ previousTotalScore: previous, previousCorrectStages: correct });
    expect(view.revealedOptions[0]).toMatchObject({ count: 1, percent: 100 });
    expect(view.eligibleCount).toBe(1);
    expect(projection.runtime.lifecycle.phase).toBe(PartyRuntimePhase.RESULT);
    expect(projection.answers[0].points).toBe(900);
  });
});
