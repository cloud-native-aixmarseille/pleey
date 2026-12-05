import { inject, injectable } from 'inversify';
import { lazy } from 'react';
import { QuizManagementFacade } from '../../../../../application/game/types/quiz/facades/quiz-management.facade';
import type { PresentationRouteObject, RouteFactory } from '../../../../../application/shared/ports/routing.port';
import { ProtectedRoute } from '../../../../shared/routing/protected-route';
import type { ManagementGameTypeIdParser } from '../../shared/management/playable-content-management-types.js';

const QuizManagementScreen = lazy(() =>
  import('../screens/management/quiz-management-screen').then((module) => ({ default: module.QuizManagementScreen })),
);

@injectable()
export class QuizManagementRoutesFactory implements RouteFactory {
  constructor(
    @inject('ManagementGameTypeIdParser')
    private readonly gameTypeIdentifier: ManagementGameTypeIdParser,
    @inject(QuizManagementFacade)
    private readonly quizManagementFacade: QuizManagementFacade,
  ) {}

  create(): PresentationRouteObject[] {
    return [
      {
        path: 'quizzes/:quizId',
        element: (
          <ProtectedRoute>
            <QuizManagementScreen gameTypeIdentifier={this.gameTypeIdentifier} gateway={this.quizManagementFacade} />
          </ProtectedRoute>
        ),
      },
    ];
  }
}
