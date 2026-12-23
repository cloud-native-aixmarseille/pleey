import { createAppContainer } from '../app/bootstrap/create-app-container';
import { BrowserInstallationAdapter } from '../infrastructure/ui/browser-installation.adapter';
import { runtimeConfigurationFixture } from './fixtures/runtime-configuration-fixture';

export function createTestAppContainer() {
  return createAppContainer(runtimeConfigurationFixture, new BrowserInstallationAdapter());
}
