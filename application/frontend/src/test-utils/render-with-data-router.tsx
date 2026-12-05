import { render } from '@testing-library/react';
import { cleanStores } from 'nanostores';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { onTestFinished } from 'vitest';
import { createAppProviderFactories } from '../app/bootstrap/app-provider-factory';
import { AppProviders } from '../app/bootstrap/app-providers';
import { createAppContainer } from '../app/bootstrap/create-app-container';
import { NativeAuthenticationClient } from '../infrastructure/identity/native-authentication-client';
import { runtimeConfigurationFixture } from './fixtures/runtime-configuration-fixture';

export function renderWithDataRouter(ui: ReactElement, { initialPath = '/' } = {}) {
  const container = createAppContainer(runtimeConfigurationFixture);
  const authentication = container.get(NativeAuthenticationClient);
  onTestFinished(() => cleanStores(authentication.client.$store.atoms.session));
  const providerFactories = createAppProviderFactories(container);
  const router = createMemoryRouter(
    [{ path: '*', element: <AppProviders providerFactories={providerFactories}>{ui}</AppProviders> }],
    { initialEntries: [initialPath] },
  );
  return { ...render(<RouterProvider router={router} />), router };
}
