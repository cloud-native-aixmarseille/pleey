import { Test } from '@nestjs/testing';
import { OrganizationErrorCode, ProjectErrorCode } from '@pleey/backend-workspaces/domain';
import { GameErrorCode, IdentityErrorCode, PredictionErrorCode, QuizErrorCode } from '@pleey/domain/errors';
import { describe, expect, it } from 'vitest';
import { GameErrorHttpStatusService } from '../../game/shared/error-handling/game-error-http-status.service.js';
import { PredictionErrorHttpStatusService } from '../../game/types/prediction/shared/error-handling/prediction-error-http-status.service.js';
import { QuizErrorHttpStatusService } from '../../game/types/quiz/shared/error-handling/quiz-error-http-status.service.js';
import { IdentityErrorHttpStatusService } from '../../identity/shared/error-handling/identity-error-http-status.service.js';
import { OrganizationErrorHttpStatusService } from '../../organization/shared/error-handling/organization-error-http-status.service.js';
import { ProjectErrorHttpStatusService } from '../../project/shared/error-handling/project-error-http-status.service.js';
import { ErrorCodeHttpStatusService } from './error-code-http-status.service.js';
import { ERROR_CODE_HTTP_STATUS_RESOLVERS } from './error-code-http-status-resolvers.token.js';

const NON_INTERNAL_ERROR_CODES = [
  ...Object.values(IdentityErrorCode),
  ...Object.values(GameErrorCode).filter((errorCode) => errorCode !== GameErrorCode.UNKNOWN_ERROR),
  ...Object.values(OrganizationErrorCode),
  ...Object.values(PredictionErrorCode),
  ...Object.values(ProjectErrorCode),
  ...Object.values(QuizErrorCode),
];

describe('ErrorCodeHttpStatusService', () => {
  it('maps every declared domain error code to a non-default HTTP status', async () => {
    // Arrange
    const module = await Test.createTestingModule({
      providers: [
        IdentityErrorHttpStatusService,
        GameErrorHttpStatusService,
        OrganizationErrorHttpStatusService,
        PredictionErrorHttpStatusService,
        ProjectErrorHttpStatusService,
        QuizErrorHttpStatusService,
        {
          provide: ERROR_CODE_HTTP_STATUS_RESOLVERS,
          useFactory: (
            identityErrorHttpStatusService: IdentityErrorHttpStatusService,
            gameErrorHttpStatusService: GameErrorHttpStatusService,
            organizationErrorHttpStatusService: OrganizationErrorHttpStatusService,
            predictionErrorHttpStatusService: PredictionErrorHttpStatusService,
            projectErrorHttpStatusService: ProjectErrorHttpStatusService,
            quizErrorHttpStatusService: QuizErrorHttpStatusService,
          ) => [
            identityErrorHttpStatusService,
            quizErrorHttpStatusService,
            gameErrorHttpStatusService,
            organizationErrorHttpStatusService,
            predictionErrorHttpStatusService,
            projectErrorHttpStatusService,
          ],
          inject: [
            IdentityErrorHttpStatusService,
            GameErrorHttpStatusService,
            OrganizationErrorHttpStatusService,
            PredictionErrorHttpStatusService,
            ProjectErrorHttpStatusService,
            QuizErrorHttpStatusService,
          ],
        },
        ErrorCodeHttpStatusService,
      ],
    }).compile();
    // Act
    const service = module.get(ErrorCodeHttpStatusService);

    // Assert
    for (const errorCode of NON_INTERNAL_ERROR_CODES) {
      expect(service.resolve(errorCode)).not.toBe(500);
    }

    await module.close();
  });

  it('keeps UNKNOWN_ERROR mapped to internal server error', async () => {
    // Arrange
    const module = await Test.createTestingModule({
      providers: [
        GameErrorHttpStatusService,
        {
          provide: ERROR_CODE_HTTP_STATUS_RESOLVERS,
          useFactory: (gameErrorHttpStatusService: GameErrorHttpStatusService) => [gameErrorHttpStatusService],
          inject: [GameErrorHttpStatusService],
        },
        ErrorCodeHttpStatusService,
      ],
    }).compile();
    // Act
    const service = module.get(ErrorCodeHttpStatusService);

    // Assert
    expect(service.resolve(GameErrorCode.UNKNOWN_ERROR)).toBe(500);

    await module.close();
  });
});
