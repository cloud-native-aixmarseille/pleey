import { render, screen } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { describe, expect, it } from 'vitest';
import { renderWithUiProvider } from '../../../test-utils/render-with-ui-provider';
import { PresentationUiProvider, PresentationUiRoot, usePresentationThemeState } from './provider';

type PresentationUiPort = Parameters<typeof PresentationUiProvider>[0]['value'];

function MockProvider({ children }: PropsWithChildren) {
  return <div data-testid="mock-ui-provider">{children}</div>;
}

function RefreshedThemeProbe({ useThemeState }: { readonly useThemeState: typeof usePresentationThemeState }) {
  const { activeThemeName } = useThemeState();
  return <span>{activeThemeName}</span>;
}

function ThemeStateProbe() {
  const { activeColorScheme, activeThemeId, activeThemeName, availableColorSchemes, availableThemes } =
    usePresentationThemeState();

  return (
    <div>
      <span data-testid="active-color-scheme">{activeColorScheme}</span>
      <span data-testid="active-theme-id">{activeThemeId}</span>
      <span data-testid="active-theme-name">{activeThemeName}</span>
      <span data-testid="color-scheme-count">{String(availableColorSchemes.length)}</span>
      <span data-testid="theme-count">{String(availableThemes.length)}</span>
    </div>
  );
}

describe('provider', () => {
  it('keeps the mounted UI provider available to a reloaded consumer module', async () => {
    // Arrange: a versioned import reproduces a new module instance loaded during development.
    const { usePresentationThemeState: useRefreshedThemeState } = (await import(
      // @ts-expect-error Vite supports versioned module URLs for this HMR regression.
      './provider.tsx?context-regression'
    )) as typeof import('./provider');

    // Act
    renderWithUiProvider(<RefreshedThemeProbe useThemeState={useRefreshedThemeState} />);

    // Assert
    expect(screen.getByText('Cyber Arcade')).toBeInTheDocument();
  });

  describe('PresentationUiRoot()', () => {
    it('renders children through the configured ui provider', () => {
      // Arrange
      const uiPort: PresentationUiPort = {
        Provider: MockProvider,
        ThemePreview: MockProvider,
        useThemeState: () => ({
          activeColorScheme: 'dark',
          activeThemeId: 'cyber-arcade',
          activeThemeName: 'Cyber Arcade',
          availableColorSchemes: ['light', 'dark'],
          availableThemes: [{ id: 'cyber-arcade', name: 'Cyber Arcade' }],
          setActiveColorScheme: () => undefined,
          setActiveTheme: () => undefined,
          applyScopedTheme: () => () => undefined,
        }),
      };

      // Act
      render(
        <PresentationUiProvider value={uiPort}>
          <PresentationUiRoot>
            <span data-testid="child">child</span>
          </PresentationUiRoot>
        </PresentationUiProvider>,
      );

      // Assert
      expect(screen.getByTestId('mock-ui-provider')).toBeInTheDocument();
      expect(screen.getByTestId('child')).toBeInTheDocument();
    });

    it('exposes theme state through the presentation provider hook', () => {
      // Arrange
      const uiPort: PresentationUiPort = {
        Provider: MockProvider,
        ThemePreview: MockProvider,
        useThemeState: () => ({
          activeColorScheme: 'dark',
          activeThemeId: 'cyber-arcade',
          activeThemeName: 'Cyber Arcade',
          availableColorSchemes: ['light', 'dark'],
          availableThemes: [{ id: 'cyber-arcade', name: 'Cyber Arcade' }],
          setActiveColorScheme: () => undefined,
          setActiveTheme: () => undefined,
          applyScopedTheme: () => () => undefined,
        }),
      };

      // Act
      render(
        <PresentationUiProvider value={uiPort}>
          <ThemeStateProbe />
        </PresentationUiProvider>,
      );

      // Assert
      expect(screen.getByTestId('active-color-scheme')).toHaveTextContent('dark');
      expect(screen.getByTestId('active-theme-id')).toHaveTextContent('cyber-arcade');
      expect(screen.getByTestId('active-theme-name')).toHaveTextContent('Cyber Arcade');
      expect(screen.getByTestId('color-scheme-count')).toHaveTextContent('2');
      expect(screen.getByTestId('theme-count')).toHaveTextContent('1');
    });
  });
});
