import { inject, injectable } from 'inversify';
import { lazy } from 'react';
import { type InstallationPort, InstallationPortToken } from '../../../application/shared/ports/installation.port';
import type { PresentationRouteObject, RouteFactory } from '../../../application/shared/ports/routing.port';

const InstallationScreen = lazy(() =>
  import('../screens/installation-screen').then((module) => ({ default: module.InstallationScreen })),
);

@injectable()
export class InstallationRoutesFactory implements RouteFactory {
  constructor(@inject(InstallationPortToken) private readonly installation: InstallationPort) {}

  create(): PresentationRouteObject[] {
    return [{ path: 'install', element: <InstallationScreen installation={this.installation} /> }];
  }
}
