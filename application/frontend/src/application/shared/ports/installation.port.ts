export const InstallationPortToken = Symbol('InstallationPort');

export enum InstallationStatus {
  MANUAL = 'manual',
  AVAILABLE = 'available',
  PROMPTING = 'prompting',
  DISMISSED = 'dismissed',
  ACCEPTED = 'accepted',
  STANDALONE = 'standalone',
}

export interface InstallationPort {
  readonly getStatus: () => InstallationStatus;
  readonly subscribe: (listener: () => void) => () => void;
  requestInstallation(): Promise<void>;
}
