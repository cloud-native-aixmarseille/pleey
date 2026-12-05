import type { AppEnvironment } from '@pleey/backend-configuration';
import type { CapabilityValues } from '@pleey/domain/capabilities';
import { AppConfiguration } from './app-configuration.js';
import type { AppRuntimeConfiguration } from './app-runtime-configuration.token.js';

export function loadAppRuntimeConfiguration(
  environment: AppEnvironment,
  capabilities: CapabilityValues,
): AppRuntimeConfiguration {
  return new AppConfiguration(environment, capabilities).getRuntimeConfiguration();
}
