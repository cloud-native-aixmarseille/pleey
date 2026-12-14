import { describe, expect, it, vi } from 'vitest';
import { InstallationStatus } from '../../application/shared/ports/installation.port';
import { BrowserInstallationAdapter } from './browser-installation.adapter';

function offer(prompt: () => Promise<unknown>) {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
  window.dispatchEvent(event);
  return event;
}

describe('BrowserInstallationAdapter', () => {
  it('defers a browser offer and consumes it synchronously once, even on a double click', async () => {
    // Arrange
    const adapter = new BrowserInstallationAdapter();
    const dispose = adapter.listen();
    const prompt = vi.fn().mockResolvedValue({ outcome: 'dismissed' });
    const listener = vi.fn();
    const unsubscribe = adapter.subscribe(listener);
    // Act + Assert
    try {
      const event = offer(prompt);
      expect(event.defaultPrevented).toBe(true);
      expect(adapter.getStatus()).toBe(InstallationStatus.AVAILABLE);
      expect(prompt).not.toHaveBeenCalled();
      const first = adapter.requestInstallation();
      const second = adapter.requestInstallation();

      expect(prompt).toHaveBeenCalledTimes(1);
      expect(adapter.getStatus()).toBe(InstallationStatus.PROMPTING);
      await Promise.all([first, second]);
      expect(adapter.getStatus()).toBe(InstallationStatus.DISMISSED);
      unsubscribe();
      offer(prompt);
      expect(listener).toHaveBeenCalledTimes(3);
    } finally {
      dispose();
    }
    expect(offer(prompt).defaultPrevented).toBe(false);
    await adapter.requestInstallation();
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it('keeps manual instructions available on failure and ignores a late result after appinstalled', async () => {
    // Arrange
    const adapter = new BrowserInstallationAdapter();
    const dispose = adapter.listen();
    // Act + Assert
    try {
      offer(vi.fn().mockRejectedValue(new Error('expired')));
      await adapter.requestInstallation();
      expect(adapter.getStatus()).toBe(InstallationStatus.MANUAL);
      offer(vi.fn().mockResolvedValue({ outcome: 'dismissed' }));
      const pending = adapter.requestInstallation();
      window.dispatchEvent(new Event('appinstalled'));
      await pending;

      expect(adapter.getStatus()).toBe(InstallationStatus.ACCEPTED);
    } finally {
      dispose();
    }
  });

  it('limits standalone mode to this window and drops an outstanding offer on display changes', async () => {
    // Arrange
    const display = Object.assign(new EventTarget(), {
      matches: false,
      media: '(display-mode: standalone)',
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
    });
    const mediaQuery = vi.spyOn(window, 'matchMedia').mockReturnValue(display);
    const adapter = new BrowserInstallationAdapter();
    const prompt = vi.fn();
    const dispose = adapter.listen();
    // Act + Assert
    try {
      offer(prompt);
      Object.assign(display, { matches: true });
      display.dispatchEvent(new Event('change'));
      await adapter.requestInstallation();

      expect(prompt).not.toHaveBeenCalled();
      expect(adapter.getStatus()).toBe(InstallationStatus.STANDALONE);
      expect(offer(prompt).defaultPrevented).toBe(false);
      Object.assign(display, { matches: false });
      display.dispatchEvent(new Event('change'));
      expect(adapter.getStatus()).toBe(InstallationStatus.MANUAL);
    } finally {
      dispose();
      mediaQuery.mockRestore();
    }
  });
});
