import { PartyRoundState } from '@pleey/domain/party';
import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PartyStageFixtureFactory } from '../../../../../../../test-utils/fixtures/party-stage-fixture-factory';
import { renderWithUiProvider } from '../../../../../../../test-utils/render-with-ui-provider';
import { KeyboardShortcutsProvider } from '../../../../../../shared/keyboard';
import { predictionRuntimeCopy } from '../../../../prediction/screens/live/components/prediction-runtime-copy';
import { quizRuntimeCopy } from '../../../../quiz/screens/live/components/quiz-runtime-copy';
import { PlayableChoicePlayerStageSurface } from './playable-choice-player-stage-surface';

vi.mock('../../../../../../shared/i18n/use-presentation-translation', async () => {
  const { PresentationTranslationMockFactory } = await import(
    'src/test-utils/mocks/presentation-translation-mock-factory'
  );
  return new PresentationTranslationMockFactory().createModule();
});

const fixtures = new PartyStageFixtureFactory();

describe('PlayableChoicePlayerStageSurface', () => {
  it.each([
    { mobile: false, position: 0, copy: quizRuntimeCopy, key: 'quiz', reading: true },
    { mobile: true, position: 0, copy: quizRuntimeCopy, key: 'quiz', reading: true },
    { mobile: true, position: 4, copy: quizRuntimeCopy, key: 'quiz', reading: false },
    { mobile: true, position: 9, copy: quizRuntimeCopy, key: 'quiz', reading: false },
    { mobile: true, position: 4, copy: predictionRuntimeCopy, key: 'prediction', reading: false },
  ])(
    'shows game-type stage progress for $key without opening a menu (mobile: $mobile, position: $position)',
    ({ mobile, position, copy, key, reading }) => {
      // Arrange
      vi.useFakeTimers();
      vi.setSystemTime(reading ? 100_000 : 105_000);
      vi.stubGlobal('matchMedia', (media: string) => ({
        matches: mobile,
        media,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }));
      const party = fixtures.createObservation(
        { stagePosition: position, totalStages: 10 },
        { roundState: reading ? PartyRoundState.READING : PartyRoundState.OPEN },
      );

      try {
        // Act
        renderWithUiProvider(
          <KeyboardShortcutsProvider>
            <PlayableChoicePlayerStageSurface
              copy={copy}
              testIdPrefix={key}
              party={party}
              onLeaveParty={vi.fn()}
              onSubmitAction={vi.fn()}
              pendingActionId={null}
              playerActionErrorMessage={null}
            />
          </KeyboardShortcutsProvider>,
        );

        // Assert
        expect(
          screen.getByText(`game.types.${key}.runtime.stageProgress (current=${position + 1}, total=10)`),
        ).toBeVisible();
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
      }
    },
  );

  it.each([false, true])(
    'hides all answers and ignores keyboard shortcuts during reading (mobile/reduced motion: %s)',
    (matches) => {
      // Arrange
      vi.useFakeTimers();
      vi.setSystemTime(100_000);
      vi.stubGlobal('matchMedia', (media: string) => ({
        matches,
        media,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }));
      const onSubmitAction = vi.fn();
      // Act + Assert
      try {
        // Act
        renderWithUiProvider(
          <KeyboardShortcutsProvider>
            <PlayableChoicePlayerStageSurface
              copy={quizRuntimeCopy}
              testIdPrefix="quiz"
              party={fixtures.createObservation()}
              onLeaveParty={vi.fn()}
              onSubmitAction={onSubmitAction}
              pendingActionId={null}
              playerActionErrorMessage={null}
            />
          </KeyboardShortcutsProvider>,
        );
        fireEvent.keyDown(document, { key: '1' });
        // Assert
        expect(screen.getByText('Which answer?')).toBeInTheDocument();
        expect(screen.queryByText('First answer')).not.toBeInTheDocument();
        expect(screen.queryByText('Second answer')).not.toBeInTheDocument();
        expect(onSubmitAction).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
      }
    },
  );

  it.each([false, true])('waits for the server to open voting (untimed: %s)', (untimed) => {
    // Arrange
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const onSubmitAction = vi.fn();
    const party = fixtures.createObservation(
      untimed ? { stageEndsAtEpochMs: null, stageTimeLimitSeconds: 0, stageRemainingDurationMs: null } : {},
    );
    const surface = (roundState: string) => (
      <KeyboardShortcutsProvider>
        <PlayableChoicePlayerStageSurface
          copy={quizRuntimeCopy}
          testIdPrefix="quiz"
          party={{ ...party, roundState }}
          onLeaveParty={vi.fn()}
          onSubmitAction={onSubmitAction}
          pendingActionId={null}
          playerActionErrorMessage={null}
        />
      </KeyboardShortcutsProvider>
    );
    const { rerender } = renderWithUiProvider(surface(PartyRoundState.READING));
    try {
      // Act + Assert: a delayed patch cannot authorize answers from the browser clock.
      act(() => vi.advanceTimersByTime(4_000));
      expect(screen.queryByRole('button', { name: 'First answer' })).not.toBeInTheDocument();
      fireEvent.keyDown(document, { key: '1' });
      expect(onSubmitAction).not.toHaveBeenCalled();
      rerender(surface(PartyRoundState.OPEN));
      fireEvent.click(screen.getByRole('button', { name: 'First answer' }));
      expect(screen.getByRole('button', { name: 'Second answer' })).toBeEnabled();
      expect(onSubmitAction).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows answers immediately when reconnecting after the reading deadline', () => {
    // Arrange
    vi.useFakeTimers();
    vi.setSystemTime(105_000);
    // Act + Assert
    try {
      // Act
      renderWithUiProvider(
        <KeyboardShortcutsProvider>
          <PlayableChoicePlayerStageSurface
            copy={quizRuntimeCopy}
            testIdPrefix="quiz"
            party={fixtures.createObservation({}, { roundState: PartyRoundState.OPEN })}
            onLeaveParty={vi.fn()}
            onSubmitAction={vi.fn()}
            pendingActionId={null}
            playerActionErrorMessage={null}
          />
        </KeyboardShortcutsProvider>,
      );
      // Assert
      expect(screen.getByRole('button', { name: 'First answer' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Second answer' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows an answer change as selected and awaiting confirmation', () => {
    // Arrange
    vi.useFakeTimers();
    vi.setSystemTime(105_000);
    const baseParty = fixtures.createObservation({}, { roundState: PartyRoundState.OPEN });
    const secondActionId = baseParty.context!.stage!.current!.actions[1].id;
    const party = {
      ...baseParty,
      settings: { ...baseParty.settings, allowOptionChangeAfterVoting: true },
    };
    // Act
    renderWithUiProvider(
      <KeyboardShortcutsProvider>
        <PlayableChoicePlayerStageSurface
          copy={quizRuntimeCopy}
          testIdPrefix="quiz"
          party={party}
          onLeaveParty={vi.fn()}
          onSubmitAction={vi.fn()}
          pendingActionId={secondActionId}
          playerActionErrorMessage={null}
        />
      </KeyboardShortcutsProvider>,
    );
    // Assert
    expect(screen.getByRole('button', { name: 'Second answer' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Second answer' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('game.party.player.route.answerSending');
    expect(screen.getByRole('button', { name: 'First answer' })).not.toHaveAttribute('aria-busy');
  });
});
