import { type Container, ContainerModule } from 'inversify';
import { createElement } from 'react';
import { createBrowserRouter, Outlet } from 'react-router-dom';
import { ROUTE_FACTORY, type RouteFactory } from '../../../../application/shared/ports/routing.port';
import { InstallationRoutesFactory } from '../../../../presentation/shared/routes/installation-routes-factory';
import { ROUTE_REGISTRY, RouteRegistry } from '../../../routing/route-registry';
import { AppProviderFactoryToken, createAppProviderFactories } from '../../app-provider-factory';
import { AppProviders } from '../../app-providers';
import { AppRoutingProviderFactory } from './app-routing-provider-factory';

export const routingContainerModule = new ContainerModule(({ bind }) => {
  bind<RouteRegistry>(ROUTE_REGISTRY).to(RouteRegistry).inSingletonScope();
  bind<RouteFactory>(ROUTE_FACTORY).to(InstallationRoutesFactory).inSingletonScope();
  bind(AppRoutingProviderFactory).toSelf().inSingletonScope();
  bind(AppProviderFactoryToken).toService(AppRoutingProviderFactory);
});

export function createAppRouter(container: Container): ReturnType<typeof createBrowserRouter> {
  const routeRegistry = container.get<RouteRegistry>(ROUTE_REGISTRY);
  return createBrowserRouter([
    {
      element: createElement(
        AppProviders,
        { providerFactories: createAppProviderFactories(container) },
        createElement(Outlet),
      ),
      children: routeRegistry.getRoutes(),
    },
  ]);
}
