import { inject, injectable } from 'inversify';
import { lazy } from 'react';
import { PredictionManagementFacade } from '../../../../../application/game/types/prediction/facades/prediction-management.facade';
import type { PresentationRouteObject, RouteFactory } from '../../../../../application/shared/ports/routing.port';
import { ProtectedRoute } from '../../../../shared/routing/protected-route';
import type { ManagementGameTypeIdParser } from '../../shared/management/playable-content-management-types.js';

const PredictionManagementScreen = lazy(() =>
  import('../screens/management/prediction-management-screen').then((module) => ({
    default: module.PredictionManagementScreen,
  })),
);

@injectable()
export class PredictionManagementRoutesFactory implements RouteFactory {
  constructor(
    @inject('ManagementGameTypeIdParser')
    private readonly gameTypeIdentifier: ManagementGameTypeIdParser,
    @inject(PredictionManagementFacade)
    private readonly predictionManagementFacade: PredictionManagementFacade,
  ) {}

  create(): PresentationRouteObject[] {
    return [
      {
        path: 'predictions/:predictionId',
        element: (
          <ProtectedRoute>
            <PredictionManagementScreen
              gameTypeIdentifier={this.gameTypeIdentifier}
              gateway={this.predictionManagementFacade}
            />
          </ProtectedRoute>
        ),
      },
    ];
  }
}
