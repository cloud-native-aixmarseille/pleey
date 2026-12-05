import type { AuthenticationModuleConfiguration } from '@pleey/backend-identity/infrastructure';
import type { MediaProcessingConfig, MediaStorageConfig } from '@pleey/backend-media/infrastructure';
import type { CapabilityValues } from '@pleey/domain/capabilities';
import type { AppServerConfig } from './app-server-config.token.js';

export interface AppRuntimeConfiguration {
  readonly capabilities: CapabilityValues;
  readonly identity: AuthenticationModuleConfiguration;
  readonly applicationVersion: string;
  readonly feedbackUrl: string;
  readonly mediaStorage: MediaStorageConfig | null;
  readonly mediaProcessing: MediaProcessingConfig | null;
  readonly playableContentImportMaxFileSizeBytes: number;
  readonly server: AppServerConfig;
}
export const APP_RUNTIME_CONFIGURATION = Symbol('APP_RUNTIME_CONFIGURATION');
