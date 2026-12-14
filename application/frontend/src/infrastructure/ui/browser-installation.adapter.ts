import { type InstallationPort, InstallationStatus } from '../../application/shared/ports/installation.port';

interface InstallChoice {
  readonly outcome: 'accepted' | 'dismissed';
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<InstallChoice | undefined>;
  readonly userChoice?: Promise<InstallChoice>;
}

function isInstallPrompt(event: Event): event is InstallPromptEvent {
  return 'prompt' in event && typeof event.prompt === 'function';
}

/** Owns the browser's single-use prompt for the lifetime of this document. */
export class BrowserInstallationAdapter implements InstallationPort {
  private readonly listeners = new Set<() => void>();
  private status = InstallationStatus.MANUAL;
  private deferred: InstallPromptEvent | undefined;
  private prompting: InstallPromptEvent | undefined;

  readonly getStatus = () => this.status;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  listen(): () => void {
    const display = window.matchMedia('(display-mode: standalone)');
    const updateDisplay = () => {
      this.deferred = undefined;
      const standalone = display.matches || ('standalone' in navigator && navigator.standalone === true);
      this.publish(standalone ? InstallationStatus.STANDALONE : InstallationStatus.MANUAL);
    };
    const defer = (event: Event) => {
      if (!isInstallPrompt(event) || this.status === InstallationStatus.STANDALONE) return;
      event.preventDefault();
      this.deferred = event;
      this.publish(InstallationStatus.AVAILABLE);
    };
    const installed = () => {
      this.deferred = undefined;
      if (this.status !== InstallationStatus.STANDALONE) this.publish(InstallationStatus.ACCEPTED);
    };

    updateDisplay();
    display.addEventListener('change', updateDisplay);
    window.addEventListener('beforeinstallprompt', defer);
    window.addEventListener('appinstalled', installed);
    return () => {
      display.removeEventListener('change', updateDisplay);
      window.removeEventListener('beforeinstallprompt', defer);
      window.removeEventListener('appinstalled', installed);
      this.listeners.clear();
      this.deferred = undefined;
      this.prompting = undefined;
      this.status = InstallationStatus.MANUAL;
    };
  }

  async requestInstallation(): Promise<void> {
    const event = this.deferred;
    if (!event) return;
    this.deferred = undefined;
    this.prompting = event;
    this.publish(InstallationStatus.PROMPTING);
    try {
      // Call synchronously in the click handler while transient activation is still valid.
      const choice = (await event.prompt()) ?? (await event.userChoice);
      if (this.prompting !== event) return;
      this.publish(choice?.outcome === 'accepted' ? InstallationStatus.ACCEPTED : InstallationStatus.DISMISSED);
    } catch {
      if (this.prompting === event) this.publish(InstallationStatus.MANUAL);
    }
  }

  private publish(status: InstallationStatus): void {
    if (status !== InstallationStatus.PROMPTING) this.prompting = undefined;
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}
