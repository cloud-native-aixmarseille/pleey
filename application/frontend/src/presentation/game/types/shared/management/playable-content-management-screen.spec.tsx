import { PlayableContentValuePolicy } from '@pleey/domain/game';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { MediaSubmissionFixtureFactory } from '../../../../../test-utils/fixtures/media-submission-fixture-factory';
import { GameTypeIdentifierMockFactory } from '../../../../../test-utils/mocks/game-type-identifier-mock-factory';
import { renderWithUiProvider } from '../../../../../test-utils/render-with-ui-provider';
import { provideWorkspaceDependencies } from '../../../../workspace/shared/contexts/workspace-dependencies-context';
import { PlayableContentManagementScreen } from './playable-content-management-screen';
import { PlayableItemEditorValidator } from './playable-item-editor-validator';

vi.mock('../../../../identity/contexts/auth-context', async (importOriginal) => {
  const { AuthContextMockFactory } = await import('src/test-utils/mocks/auth-context-mock-factory');
  return new AuthContextMockFactory().createPartialModule(importOriginal, { isAuthenticated: true });
});
vi.mock('../../../../shared/media/media-access-context', async () => {
  const { createMediaAccessFixture } = await import('src/test-utils/fixtures/media-access.fixture');
  return { useMediaAccess: () => createMediaAccessFixture().access };
});
const gameTypeIdentifier = new GameTypeIdentifierMockFactory().create();
const gameTypeId = gameTypeIdentifier.parse(12);

const { navigateMock } = vi.hoisted(() => ({ navigateMock: vi.fn() }));

vi.mock('../../../../shared/guide/guide-context', () => ({
  useGuide: () => ({ isCompleted: () => false, startTour: () => false, stopTour: () => undefined }),
}));

vi.mock('../../../../shared/i18n/use-presentation-translation', async () => {
  const { PresentationTranslationMockFactory } = await import(
    'src/test-utils/mocks/presentation-translation-mock-factory'
  );

  return new PresentationTranslationMockFactory().createModule();
});

vi.mock('../../../../shared/routing/router', async (importOriginal) => {
  const { RoutingMockFactory } = await import('src/test-utils/mocks/routing-mock-factory');

  return new RoutingMockFactory().createPartialModule(importOriginal, {
    navigate: navigateMock,
  });
});

describe('PlayableContentManagementScreen', () => {
  const gateway = {
    createItem: vi.fn(),
    deleteGame: vi.fn(),
    deleteItem: vi.fn(),
    load: vi.fn(),
    updateItem: vi.fn(),
    updateMetadata: vi.fn(),
  };

  function arrangeGatewayDefaults() {
    navigateMock.mockReset();
    gateway.createItem.mockReset();
    gateway.deleteGame.mockReset();
    gateway.deleteItem.mockReset();
    gateway.load.mockReset();
    gateway.updateItem.mockReset();
    gateway.updateMetadata.mockReset();

    gateway.load.mockResolvedValue({
      game: {
        id: 12,
        title: 'Arcade Quiz',
        description: 'Live rounds',
        allowOptionChangeAfterVoting: false,
        itemCount: 2,
      },
      items: [
        {
          id: 21,
          kind: 'multiple',
          options: [
            { id: 1, isCorrect: true, position: 0, text: 'A' },
            { id: 2, isCorrect: false, position: 1, text: 'B' },
            { id: 3, isCorrect: false, position: 2, text: 'C' },
            { id: 4, isCorrect: false, position: 3, text: 'D' },
          ],
          points: 1000,
          position: 0,
          text: 'First question',
          timeLimit: 20,
        },
        {
          id: 22,
          kind: 'multiple',
          options: [
            { id: 5, isCorrect: true, position: 0, text: 'One' },
            { id: 6, isCorrect: false, position: 1, text: 'Two' },
          ],
          points: 500,
          position: 1,
          text: 'Second question',
          timeLimit: 15,
        },
      ],
    });
    gateway.createItem.mockResolvedValue({
      id: 23,
      kind: 'multiple',
      options: [
        { id: 7, isCorrect: true, position: 0, text: 'Alpha' },
        { id: 8, isCorrect: false, position: 1, text: 'Beta' },
      ],
      points: 1000,
      position: 2,
      text: 'New question',
      timeLimit: 20,
    });
    gateway.updateItem.mockImplementation(async (itemId, input) => ({
      id: itemId,
      kind: input.kind,
      options: input.options,
      points: input.points,
      position: input.position ?? 0,
      text: input.text,
      timeLimit: input.timeLimit,
    }));
  }

  function renderScreen({ allowMedia = false }: { readonly allowMedia?: boolean } = {}) {
    return renderWithUiProvider(
      provideWorkspaceDependencies(
        <MemoryRouter>
          <PlayableContentManagementScreen
            allowMedia={allowMedia}
            gameTypeId={gameTypeId}
            gateway={gateway}
            itemKindConfig={{
              defaultKind: 'multiple',
              options: [
                {
                  correctSelectionMode: 'multiple',
                  labelKey: 'game.types.quiz.management.kindMultiple',
                  value: 'multiple',
                },
                {
                  correctSelectionMode: 'single',
                  fixedOptions: [
                    { booleanValue: true, labelKey: 'game.types.quiz.management.true', text: null },
                    { booleanValue: false, labelKey: 'game.types.quiz.management.false', text: null },
                  ],
                  labelKey: 'game.types.quiz.management.kindTrueFalse',
                  value: 'truefalse',
                },
              ],
            }}
            translationRoot="game.types.quiz.management"
          />
        </MemoryRouter>,
        {
          gameTypeParser: {
            parseOrNull: () => null,
          },
          themeManagementFacade: {} as never,
          mediaRecovery: new MediaSubmissionFixtureFactory().create().recovery,
          organizationFormFacade: {} as never,
          organizationIdentifier: {
            parseOrNull: () => null,
          },
          playableItemEditorValidator: new PlayableItemEditorValidator(new PlayableContentValuePolicy()),
          projectFormFacade: {} as never,
          projectIdentifier: {
            parseOrNull: () => null,
          },
        },
      ),
    );
  }

  it('shows the total, rail positions, and selected stage number', async () => {
    // Arrange
    arrangeGatewayDefaults();

    // Act
    renderScreen();
    const rail = within(await screen.findByRole('list', { name: 'game.types.quiz.management.itemsTitle' }));

    // Assert
    expect(screen.getByText('game.types.quiz.management.summary (count=2)')).toBeInTheDocument();
    expect(rail.getAllByRole('listitem')[0]).toHaveTextContent('game.types.quiz.management.itemPosition (position=1)');
    expect(rail.getAllByRole('listitem')[1]).toHaveTextContent('game.types.quiz.management.itemPosition (position=2)');
    expect(
      screen.getByRole('heading', { name: 'game.types.quiz.management.editItemTitle (position=1)' }),
    ).toBeInTheDocument();
  });

  it('creates an item from the inline editor', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.createItem' }));
    const textboxes = screen.getAllByRole('textbox');
    fireEvent.change(textboxes[0], { target: { value: 'New question' } });
    fireEvent.change(textboxes[1], { target: { value: 'Alpha' } });
    fireEvent.change(textboxes[2], { target: { value: 'Beta' } });
    const createButtons = screen.getAllByRole('button', {
      name: 'game.types.quiz.management.createItem',
    });
    // Act
    await user.click(createButtons[createButtons.length - 1]);

    // Assert
    await waitFor(() => {
      expect(gateway.createItem).toHaveBeenCalledWith(gameTypeId, {
        clearMedia: undefined,
        kind: 'multiple',
        options: [
          { id: null, isCorrect: true, position: 0, text: 'Alpha' },
          { id: null, isCorrect: false, position: 1, text: 'Beta' },
        ],
        points: 1000,
        position: 2,
        text: 'New question',
        timeLimit: 20,
      });
    });
  });

  it('preserves success and danger theme tokens when False is selected as the correct answer', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();
    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.createItem' }));
    await user.selectOptions(screen.getByRole('combobox'), 'truefalse');
    const trueGroup = screen.getByRole('group', { name: 'game.types.quiz.management.true' });
    const falseGroup = screen.getByRole('group', { name: 'game.types.quiz.management.false' });
    const trueButton = within(trueGroup).getByRole('button');
    const falseButton = within(falseGroup).getByRole('button');
    expect(trueGroup.style.border).toContain('var(--ui-color-border-success)');
    expect(falseGroup.style.border).toContain('var(--ui-color-border-danger)');
    expect(trueButton).toHaveAttribute('aria-pressed', 'true');

    // Act
    await user.click(falseButton);

    // Assert
    expect(trueGroup.style.border).toContain('var(--ui-color-border-success)');
    expect(falseGroup.style.border).toContain('var(--ui-color-border-danger)');
    expect(trueGroup.style.background).toContain('var(--ui-color-brand-success)');
    expect(falseGroup.style.background).toBe('var(--ui-color-surface-danger)');
    expect(trueButton).toHaveAttribute('aria-pressed', 'false');
    expect(falseButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('resets the editor to a blank creation form after creating an item', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.createItem' }));
    const textboxes = screen.getAllByRole('textbox');
    fireEvent.change(textboxes[0], { target: { value: 'New question' } });
    fireEvent.change(textboxes[1], { target: { value: 'Alpha' } });
    fireEvent.change(textboxes[2], { target: { value: 'Beta' } });
    const createButtons = screen.getAllByRole('button', {
      name: 'game.types.quiz.management.createItem',
    });
    // Act
    await user.click(createButtons[createButtons.length - 1]);

    // Assert
    await waitFor(() => {
      expect(gateway.createItem).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByRole('heading', { name: 'game.types.quiz.management.createItemTitle' })).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')[0]).toHaveValue('');
    expect(screen.getByText('New question')).toBeInTheDocument();
    expect(screen.getByText('game.types.quiz.management.summary (count=3)')).toBeInTheDocument();
    expect(screen.getByText('game.types.quiz.management.itemPosition (position=3)')).toBeInTheDocument();
  });

  it('allows adding a fifth answer option while creating an item', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.createItem' }));

    await user.click(screen.getByRole('button', { name: 'game.types.quiz.management.addOutcome' }));
    await user.click(screen.getByRole('button', { name: 'game.types.quiz.management.addOutcome' }));
    // Act
    await user.click(screen.getByRole('button', { name: 'game.types.quiz.management.addOutcome' }));

    // Assert
    expect(screen.getAllByRole('textbox')).toHaveLength(6);
  });

  it('places the add-answer button after the answers and before advanced settings', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.createItem' }));

    const lastAnswer = screen.getByRole('textbox', {
      name: 'game.types.quiz.management.optionLabel (position=2)',
    });
    const addAnswerButton = screen.getByRole('button', { name: 'game.types.quiz.management.addOutcome' });
    const advancedSettings = screen.getByText('game.types.quiz.management.advancedSettings');

    // Act
    const answerToButton = lastAnswer.compareDocumentPosition(addAnswerButton);
    const buttonToAdvancedSettings = addAnswerButton.compareDocumentPosition(advancedSettings);

    // Assert
    expect(answerToButton & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(buttonToAdvancedSettings & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('asks for confirmation before removing an outcome while creating an item', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.createItem' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'game.types.quiz.management.addOutcome' }));

    // Assert
    expect(screen.getAllByRole('textbox')).toHaveLength(4);

    await user.click(screen.getAllByRole('button', { name: 'game.types.quiz.management.removeOutcomeShort' })[0]);

    expect(
      await screen.findByRole('button', {
        name: 'game.types.quiz.management.removeOutcomeConfirmAction',
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(4);

    await user.click(
      await screen.findByRole('button', {
        name: 'game.types.quiz.management.removeOutcomeConfirmAction',
      }),
    );

    await waitFor(() => {
      expect(screen.getAllByRole('textbox')).toHaveLength(3);
    });
  });

  it('reorders items from the compact stage rail', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    const rail = within(await screen.findByRole('list', { name: 'game.types.quiz.management.itemsTitle' }));
    // Act
    await user.click(rail.getAllByRole('button', { name: 'game.types.quiz.management.moveItemDownShort' })[0]);

    // Assert
    await waitFor(() => {
      expect(gateway.updateItem.mock.calls).toEqual([
        [21, expect.objectContaining({ position: 2, text: 'First question' })],
        [22, expect.objectContaining({ position: 0, text: 'Second question' })],
        [21, expect.objectContaining({ position: 1, text: 'First question' })],
      ]);
    });
    const items = rail.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Second question');
    expect(items[0]).toHaveTextContent('game.types.quiz.management.itemPosition (position=1)');
    expect(items[1]).toHaveTextContent('First question');
    expect(items[1]).toHaveTextContent('game.types.quiz.management.itemPosition (position=2)');
    expect(
      screen.getByRole('heading', { name: 'game.types.quiz.management.editItemTitle (position=2)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('game.types.quiz.management.summary (count=2)')).toBeInTheDocument();
  });

  it('renumbers the selected stage after deleting an earlier stage without losing its draft', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();
    const rail = within(await screen.findByRole('list', { name: 'game.types.quiz.management.itemsTitle' }));
    await user.click(rail.getByRole('button', { name: /Second question/ }));
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Unsaved question' } });

    // Act
    await user.click(rail.getAllByRole('button', { name: 'game.types.quiz.management.deleteItemShort' })[0]);
    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.deleteItemConfirmAction' }));

    // Assert
    expect(await screen.findByText('game.types.quiz.management.summary (count=1)')).toBeInTheDocument();
    expect(rail.getAllByRole('listitem')).toHaveLength(1);
    expect(rail.getByRole('listitem')).toHaveTextContent('game.types.quiz.management.itemPosition (position=1)');
    expect(
      screen.getByRole('heading', { name: 'game.types.quiz.management.editItemTitle (position=1)' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')[0]).toHaveValue('Unsaved question');
  });

  it('shows zero stages and an unnumbered creation form after deleting every stage', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();
    const rail = within(await screen.findByRole('list', { name: 'game.types.quiz.management.itemsTitle' }));

    // Act
    for (let index = 0; index < 2; index += 1) {
      await user.click(rail.getAllByRole('button', { name: 'game.types.quiz.management.deleteItemShort' })[0]);
      await user.click(
        await screen.findByRole('button', { name: 'game.types.quiz.management.deleteItemConfirmAction' }),
      );
    }

    // Assert
    expect(await screen.findByText('game.types.quiz.management.summary (count=0)')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'game.types.quiz.management.itemsTitle' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'game.types.quiz.management.createItemTitle' })).toBeInTheDocument();
  });

  it('switches to the setup tab from the more menu and saves metadata', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.moreActions' }));
    await user.click(screen.getByRole('menuitem', { name: 'game.types.quiz.management.editGame' }));

    const titleField = await screen.findByRole('textbox', {
      name: 'game.types.quiz.management.titleLabel',
    });
    await user.clear(titleField);
    await user.type(titleField, 'Arcade Quiz Updated');
    // Act
    await user.click(screen.getByRole('button', { name: 'game.types.quiz.management.saveMetadata' }));

    // Assert
    await waitFor(() => {
      expect(gateway.updateMetadata).toHaveBeenCalledWith(gameTypeId, {
        title: 'Arcade Quiz Updated',
        description: 'Live rounds',
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent('game.types.quiz.management.savedJustNow');
  });

  it('shows only available more-menu actions', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    // Act
    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.moreActions' }));
    // Assert
    expect(screen.queryByRole('menuitem', { name: 'game.types.quiz.management.activityLog' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'game.types.quiz.management.archiveGame' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'game.types.quiz.management.duplicateGame' }),
    ).not.toBeInTheDocument();
  });

  it('switches to the review tab', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen();

    // Act
    await user.click(await screen.findByRole('tab', { name: 'game.types.quiz.management.tabReview' }));

    // Assert
    expect(await screen.findByRole('heading', { name: 'game.types.quiz.management.tabReview' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'game.types.quiz.management.reviewChecklistTitle' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'game.types.quiz.management.reviewItemsTitle' })).toBeInTheDocument();
    expect(screen.getByText('First question')).toBeInTheDocument();
    expect(screen.getByText('Second question')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'game.types.quiz.management.editItem' })).toHaveLength(2);
  });

  it('surfaces incomplete review items and links back to edit them', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    gateway.load.mockResolvedValueOnce({
      game: {
        id: 12,
        title: 'Arcade Quiz',
        description: 'Live rounds',
        itemCount: 2,
      },
      items: [
        {
          id: 21,
          kind: 'multiple',
          options: [
            { id: 1, isCorrect: true, position: 0, text: 'A' },
            { id: 2, isCorrect: false, position: 1, text: 'B' },
          ],
          points: 1000,
          position: 0,
          text: 'Ready question',
          timeLimit: 20,
        },
        {
          id: 22,
          kind: 'multiple',
          options: [{ id: 5, isCorrect: true, position: 0, text: 'One' }],
          points: 500,
          position: 1,
          text: 'Broken question',
          timeLimit: 15,
        },
      ],
    });

    renderScreen();

    // Act
    await user.click(await screen.findByRole('tab', { name: 'game.types.quiz.management.tabReview' }));

    // Assert
    expect(screen.getByText('game.types.quiz.management.validation.missingOutcome')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'game.types.quiz.management.goToFirstIssue' })).not.toHaveLength(0);
    expect(screen.getAllByRole('button', { name: 'game.types.quiz.management.editItem' })).toHaveLength(2);

    await user.click(screen.getAllByRole('button', { name: 'game.types.quiz.management.editItem' })[1]);

    expect(
      await screen.findByRole('heading', { name: 'game.types.quiz.management.editItemTitle (position=2)' }),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue('Broken question')).toBeInTheDocument();
  });

  it('requires a saved question before offering durable media submission', async () => {
    // Arrange
    arrangeGatewayDefaults();
    const user = userEvent.setup();
    renderScreen({ allowMedia: true });

    await user.click(await screen.findByRole('button', { name: 'game.types.quiz.management.createItem' }));
    const textboxes = screen.getAllByRole('textbox');
    fireEvent.change(textboxes[0], { target: { value: 'New question' } });
    fireEvent.change(textboxes[1], { target: { value: 'Alpha' } });
    fireEvent.change(textboxes[2], { target: { value: 'Beta' } });
    expect(screen.getByText('shared.processing.saveQuestionFirst')).toBeInTheDocument();
    expect(
      screen.queryByLabelText('game.types.quiz.management.mediaPickerLabel', { selector: 'input' }),
    ).not.toBeInTheDocument();

    // Act
    await user.click(screen.getAllByRole('button', { name: 'game.types.quiz.management.createItem' }).at(-1)!);

    // Assert
    await waitFor(() => {
      expect(gateway.createItem).toHaveBeenCalledWith(
        gameTypeId,
        expect.objectContaining({
          text: 'New question',
        }),
      );
    });
  });

  it.each([
    { type: 'image/gif', size: 1, errorKey: 'unsupportedMediaType' },
    { type: 'image/png', size: 5 * 1024 * 1024 + 1, errorKey: 'mediaTooLarge' },
  ])('blocks a dropped file with $errorKey and associates the error with its picker', async ({ type, size }) => {
    // Arrange
    arrangeGatewayDefaults();
    const file = new File([new Uint8Array(size)], 'prompt', { type });
    renderScreen({ allowMedia: true });
    await screen.findByDisplayValue('First question');
    const textboxes = screen.getAllByRole('textbox');
    fireEvent.change(textboxes[0], { target: { value: 'New question' } });
    fireEvent.change(textboxes[1], { target: { value: 'Alpha' } });
    fireEvent.change(textboxes[2], { target: { value: 'Beta' } });

    // Act
    fireEvent.drop(screen.getByRole('group', { name: 'game.types.quiz.management.mediaPickerLabel' }), {
      dataTransfer: { files: [file] },
    });

    // Assert
    const input = screen.getByLabelText('game.types.quiz.management.mediaPickerLabel', { selector: 'input' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(`shared.processing.mediaHelp shared.processing.invalid`);
    expect(input.getAttribute('accept')).not.toContain('*');
    expect(screen.getByRole('alert')).toHaveTextContent('shared.processing.invalid');
    expect(screen.getByRole('button', { name: 'shared.processing.submit' })).toBeDisabled();
    expect(gateway.createItem).not.toHaveBeenCalled();
  });
});
