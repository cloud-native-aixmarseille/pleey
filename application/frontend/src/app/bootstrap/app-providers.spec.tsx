import { screen } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderWithProviders } from '../../test-utils/render-with-providers';

describe('AppProviders', () => {
  describe('render()', () => {
    it('renders its children', () => {
      // Arrange
      const addListener = vi.spyOn(window, 'addEventListener');
      const removeListener = vi.spyOn(window, 'removeEventListener');
      onTestFinished(() => {
        // Native session listeners must be released before jsdom is destroyed.
        try {
          for (const [type, listener] of addListener.mock.calls) {
            if (type === 'storage') expect(removeListener).toHaveBeenCalledWith(type, listener);
          }
        } finally {
          addListener.mockRestore();
          removeListener.mockRestore();
        }
      });

      // Act
      renderWithProviders(<span data-testid="child">content</span>);

      // Assert
      expect(screen.getByTestId('child')).toBeInTheDocument();
    });

    it('renders multiple children', () => {
      // Arrange + Act
      renderWithProviders(
        <>
          <span data-testid="first">a</span>
          <span data-testid="second">b</span>
        </>,
      );

      // Assert
      expect(screen.getByTestId('first')).toBeInTheDocument();
      expect(screen.getByTestId('second')).toBeInTheDocument();
    });
  });
});
