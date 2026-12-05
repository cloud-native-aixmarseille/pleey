import { PartyRoundState } from '@pleey/domain/party';
import { act, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PartyStageFixtureFactory } from '../../../../../../../test-utils/fixtures/party-stage-fixture-factory';
import { renderWithUiProvider } from '../../../../../../../test-utils/render-with-ui-provider';
import { quizRuntimeCopy } from '../../../../quiz/screens/live/components/quiz-runtime-copy';
import { PlayableChoiceHostStagePanel } from './playable-choice-host-stage-panel';

vi.mock('../../../../../../shared/i18n/use-presentation-translation', async () => {
  const { PresentationTranslationMockFactory } = await import(
    'src/test-utils/mocks/presentation-translation-mock-factory'
  );
  return new PresentationTranslationMockFactory().createModule();
});

describe('PlayableChoiceHostStagePanel', () => {
  it('reveals host answers only when the server opens the round', () => {
    // Arrange + Act + Assert
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const party = new PartyStageFixtureFactory().createObservation();
    try {
      const view = renderWithUiProvider(
        <PlayableChoiceHostStagePanel copy={quizRuntimeCopy} testIdPrefix="quiz" party={party} />,
      );
      act(() => vi.advanceTimersByTime(3_500));
      expect(screen.queryAllByText(/^(First|Second) answer$/)).toHaveLength(0);
      view.rerender(
        <PlayableChoiceHostStagePanel
          copy={quizRuntimeCopy}
          testIdPrefix="quiz"
          party={{
            ...party,
            roundState: PartyRoundState.OPEN,
          }}
        />,
      );
      expect(screen.getByRole('heading', { name: 'Which answer?' })).toBeInTheDocument();
      expect(screen.getByText('game.types.quiz.runtime.stageProgress (current=1, total=3)')).toBeVisible();
      expect(screen.queryAllByText(/^(First|Second) answer$/)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
