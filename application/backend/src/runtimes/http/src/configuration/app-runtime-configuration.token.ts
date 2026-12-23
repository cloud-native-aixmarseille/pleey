import type { FileStorageSettings } from '@pleey/backend-file-storage/infrastructure';
import type { ImportProcessingLimits } from '@pleey/backend-games/application';
import type { AuthenticationModuleConfiguration } from '@pleey/backend-identity/infrastructure';
import type { CapabilityValues } from '@pleey/domain/capabilities';
import type { AppServerConfig } from './app-server-config.token.js';

export interface AppRuntimeConfiguration {
  readonly fileStorage: FileStorageSettings | null;
  readonly importLimits: ImportProcessingLimits;
  readonly capabilities: CapabilityValues;
  readonly identity: AuthenticationModuleConfiguration;
  readonly applicationVersion: string;
  readonly feedbackUrl: string;
  readonly mediaAccessTtlSeconds: number | null;
  readonly playableContentImportMaxFileSizeBytes: number;
  readonly server: AppServerConfig;
}
export const APP_RUNTIME_CONFIGURATION = Symbol('APP_RUNTIME_CONFIGURATION');
