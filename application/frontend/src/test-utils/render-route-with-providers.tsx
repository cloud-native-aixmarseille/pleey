import { type RenderResult, render } from '@testing-library/react';
import { cleanStores } from 'nanostores';
import type { ReactNode } from 'react';
import { createMemoryRouter, Outlet, type RouteObject, RouterProvider } from 'react-router-dom';
import { onTestFinished } from 'vitest';
import { createAppProviderFactories } from '../app/bootstrap/app-provider-factory';
import { AppProviders } from '../app/bootstrap/app-providers';
import { createAppContainer } from '../app/bootstrap/create-app-container';
import { NativeAuthenticationClient } from '../infrastructure/identity/native-authentication-client';
import { runtimeConfigurationFixture } from './fixtures/runtime-configuration-fixture';

interface RenderRouteWithProvidersOptions {
  readonly initialEntries?: string[];
  readonly routes: RouteObject[];
}

export function renderRouteWithProviders({
  initialEntries = ['/'],
  routes,
}: RenderRouteWithProvidersOptions): RenderResult {
  const container = createAppContainer(runtimeConfigurationFixture);
  const authentication = container.get(NativeAuthenticationClient);
  onTestFinished(() => cleanStores(authentication.client.$store.atoms.session));
  const providerFactories = createAppProviderFactories(container);
  const router = createMemoryRouter(
    [
      {
        element: (
          <AppProviders providerFactories={providerFactories}>
            <Outlet />
          </AppProviders>
        ),
        children: routes,
      },
    ],
    { initialEntries },
  );
  return render(<RouterProvider router={router} />);
}

export function createOutletRoute(element: ReactNode, outletContent: ReactNode): RouteObject[] {
  return [
    {
      path: '/',
      element,
      children: [{ index: true, element: outletContent }],
    },
  ];
}
