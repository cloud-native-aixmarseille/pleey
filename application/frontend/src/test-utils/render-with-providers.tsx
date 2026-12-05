import { type RenderOptions, render } from '@testing-library/react';
import { cleanStores } from 'nanostores';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { onTestFinished } from 'vitest';
import { createAppProviderFactories } from '../app/bootstrap/app-provider-factory';
import { AppProviders } from '../app/bootstrap/app-providers';
import { createAppContainer } from '../app/bootstrap/create-app-container';
import { NativeAuthenticationClient } from '../infrastructure/identity/native-authentication-client';
import { runtimeConfigurationFixture } from './fixtures/runtime-configuration-fixture';

interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  readonly initialPath?: string;
}

export function renderWithProviders(
  ui: ReactElement,
  { initialPath = '/', ...options }: RenderWithProvidersOptions = {},
) {
  const container = createAppContainer(runtimeConfigurationFixture);
  const authentication = container.get(NativeAuthenticationClient);
  onTestFinished(() => cleanStores(authentication.client.$store.atoms.session));
  const providerFactories = createAppProviderFactories(container);

  return render(ui, {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={[initialPath]}>
        <AppProviders providerFactories={providerFactories}>{children}</AppProviders>
      </MemoryRouter>
    ),
    ...options,
  });
}
