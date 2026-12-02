import { AppEnvironment } from '@pleey/backend-configuration';
import { AppConfiguration } from './app-configuration.js';
import type { AppRuntimeConfiguration } from './app-runtime-configuration.token.js';

export function loadAppRuntimeConfiguration(environment = new AppEnvironment()): AppRuntimeConfiguration {
  const configuration = new AppConfiguration(environment);

  return configuration.getRuntimeConfiguration();
}
