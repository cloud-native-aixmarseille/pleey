import { PartyCommandKind } from '@pleey/domain/party';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PartyJourneyStatus } from '../../../../../../application/game/party/shared/ports/party-journey';
import { PartyFixtureFactory } from '../../../../../../test-utils/fixtures/party-fixture-factory';
import { PartyJourneyFixtureFactory } from '../../../../../../test-utils/fixtures/party-journey-fixture-factory';
import { renderWithUiProvider } from '../../../../../../test-utils/render-with-ui-provider';
import { PartyConnectionControls } from './party-connection-controls';

vi.mock('../../../../../shared/i18n/use-presentation-translation', async () => {
  const { PresentationTranslationMockFactory } = await import(
    'src/test-utils/mocks/presentation-translation-mock-factory'
  );
  return new PresentationTranslationMockFactory().createModule();
});

describe('PartyConnectionControls', () => {
  it('requires explicit takeover and keeps password changes disabled until control is granted', async () => {
    // Arrange + Act + Assert
    const party = new PartyFixtureFactory().createPartyObservation({
      isObserverHost: true,
      canControl: false,
      passwordResetRequired: true,
    });
    const fixture = new PartyJourneyFixtureFactory().create({ journey: { party, controllerGeneration: 7 } });
    const Wrapper = fixture.wrapper;
    const { rerender } = renderWithUiProvider(
      <Wrapper>
        <PartyConnectionControls />
      </Wrapper>,
    );
    expect(fixture.journey.send).not.toHaveBeenCalled();
    expect(screen.getByLabelText('game.party.connection.newPassword')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'game.party.connection.takeControl' }));
    await waitFor(() =>
      expect(fixture.journey.send).toHaveBeenCalledWith({ kind: PartyCommandKind.CONTROL, expectedGeneration: 7 }),
    );
    Object.assign(fixture.journey, { party: { ...party, canControl: true } });
    rerender(
      <Wrapper>
        <PartyConnectionControls />
      </Wrapper>,
    );
    fireEvent.change(screen.getByLabelText('game.party.connection.newPassword'), {
      target: { value: 'new-party-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'game.party.connection.setPassword' }));
    await waitFor(() => expect(screen.getByLabelText('game.party.connection.newPassword')).toHaveValue(''));
    expect(fixture.journey.send).toHaveBeenCalledWith({
      kind: PartyCommandKind.PASSWORD,
      password: 'new-party-password',
    });
  });

  it('keeps an uncertain command visible and only allows reconciliation with an available connection', () => {
    // Arrange + Act + Assert
    const fixture = new PartyJourneyFixtureFactory().create({
      journey: { uncertain: true, status: PartyJourneyStatus.RECONNECTING },
    });
    const Wrapper = fixture.wrapper;
    const { rerender } = renderWithUiProvider(
      <Wrapper>
        <PartyConnectionControls />
      </Wrapper>,
    );
    expect(screen.getByText('game.party.connection.uncertain')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'game.party.connection.checkCommand' })).toBeDisabled();
    Object.assign(fixture.journey, { status: PartyJourneyStatus.OBSERVING });
    rerender(
      <Wrapper>
        <PartyConnectionControls />
      </Wrapper>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'game.party.connection.checkCommand' }));
    expect(fixture.journey.retryCommand).toHaveBeenCalledOnce();
    expect(fixture.journey.send).not.toHaveBeenCalled();
  });
  it('only reloads a confirmed incompatible client after the journey permits it', () => {
    // Arrange + Act + Assert
    const fixture = new PartyJourneyFixtureFactory().create({
      journey: { status: PartyJourneyStatus.UPDATE_REQUIRED, canReload: false },
    });
    const Wrapper = fixture.wrapper;
    const { rerender } = renderWithUiProvider(
      <Wrapper>
        <PartyConnectionControls />
      </Wrapper>,
    );
    expect(screen.getByText('shared.bootstrap.updateRequired')).toBeInTheDocument();
    const reload = screen.getByRole('button', { name: 'shared.bootstrap.reload' });
    expect(reload).toBeDisabled();
    fireEvent.click(reload);
    expect(fixture.route.reload).not.toHaveBeenCalled();
    Object.assign(fixture.journey, { canReload: true });
    rerender(
      <Wrapper>
        <PartyConnectionControls />
      </Wrapper>,
    );
    expect(fixture.route.reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'shared.bootstrap.reload' }));
    expect(fixture.route.reload).toHaveBeenCalledOnce();
  });
});
