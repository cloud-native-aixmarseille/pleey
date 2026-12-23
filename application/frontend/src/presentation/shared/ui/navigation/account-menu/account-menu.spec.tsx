import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { coerceUuidV7TestValue } from '../../../../../test-utils/fixtures/uuid-v7-test-value';
import { renderWithUiProvider } from '../../../../../test-utils/render-with-ui-provider';
import { KeyboardShortcutsProvider } from '../../../keyboard';
import { AccountMenu } from './account-menu';

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('../../../i18n/use-presentation-translation', async (importOriginal) => {
  const { PresentationTranslationMockFactory } = await import(
    'src/test-utils/mocks/presentation-translation-mock-factory'
  );

  return new PresentationTranslationMockFactory().createPartialModule(importOriginal);
});

vi.mock('../../../routing/router', async (importOriginal) => {
  const { RoutingMockFactory } = await import('src/test-utils/mocks/routing-mock-factory');

  return new RoutingMockFactory().createPartialModule(importOriginal, {
    navigate: mocks.navigate,
  });
});

vi.mock('../../../../identity/contexts/auth-context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../identity/contexts/auth-context')>();
  const { AuthContextMockFactory } = await import('src/test-utils/mocks/auth-context-mock-factory');

  return {
    ...actual,
    ...new AuthContextMockFactory().createAuthenticatedModule({
      signOut: mocks.signOut,
    }),
  };
});

describe('AccountMenu', () => {
  describe('when authenticated', () => {
    function renderAccountMenu() {
      renderWithUiProvider(
        <KeyboardShortcutsProvider>
          <AccountMenu feedbackUrl="https://example.com/feedback" />
        </KeyboardShortcutsProvider>,
      );
    }

    it('renders the account menu trigger with the username', () => {
      // Arrange + Act
      renderAccountMenu();
      // Assert
      expect(screen.getByText('captain')).toBeInTheDocument();
    });

    it('renders the authenticated user avatar in the trigger', () => {
      // Arrange + Act
      renderAccountMenu();

      // Assert
      expect(screen.getByRole('img', { name: 'captain' })).toHaveAttribute(
        'src',
        `https://api.example.com/api/avatars/users/${coerceUuidV7TestValue(1)}?v=fingerprint`,
      );
    });

    it('renders the account menu button with an accessible label', () => {
      // Arrange + Act
      renderAccountMenu();
      // Assert
      expect(screen.getByRole('button', { name: 'shared.shell.accountMenu' })).toBeInTheDocument();
    });

    it('opens a menu with profile and sign out options on click', async () => {
      // Arrange
      renderAccountMenu();
      // Act
      await userEvent.click(screen.getByRole('button', { name: 'shared.shell.accountMenu' }));
      // Assert
      expect(screen.getByRole('menuitem', { name: 'shared.shell.profileLink' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'shared.shell.signOutAction' })).toBeInTheDocument();
    });

    it('navigates to profile when profile menu item is clicked', async () => {
      // Arrange
      renderAccountMenu();
      await userEvent.click(screen.getByRole('button', { name: 'shared.shell.accountMenu' }));
      // Act
      await userEvent.click(screen.getByRole('menuitem', { name: 'shared.shell.profileLink' }));
      // Assert
      expect(mocks.navigate).toHaveBeenCalledWith('/identity/profile');
    });

    it('navigates to the installation page and closes the menu when the install item is clicked', async () => {
      // Arrange
      renderAccountMenu();
      await userEvent.click(screen.getByRole('button', { name: 'shared.shell.accountMenu' }));
      // Act
      await userEvent.click(screen.getByRole('menuitem', { name: 'shared.installation.title' }));
      // Assert
      expect(mocks.navigate).toHaveBeenCalledWith('/install');
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('calls signOut when sign out menu item is clicked', async () => {
      // Arrange
      renderAccountMenu();
      await userEvent.click(screen.getByRole('button', { name: 'shared.shell.accountMenu' }));
      // Act
      await userEvent.click(screen.getByRole('menuitem', { name: 'shared.shell.signOutAction' }));
      // Assert
      expect(mocks.signOut).toHaveBeenCalled();
    });

    it('closes the opened menu when Escape is pressed', async () => {
      // Arrange
      renderAccountMenu();

      // Act
      await userEvent.click(screen.getByRole('button', { name: 'shared.shell.accountMenu' }));
      // Assert
      expect(screen.getByRole('menu')).toBeInTheDocument();

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('toggles the account menu when pressing the U shortcut', () => {
      // Arrange + Act
      renderAccountMenu();

      // Assert
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();

      fireEvent.keyDown(document, { key: 'u' });
      expect(screen.getByRole('menu')).toBeInTheDocument();

      fireEvent.keyDown(document, { key: 'u' });
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });
  });
});
