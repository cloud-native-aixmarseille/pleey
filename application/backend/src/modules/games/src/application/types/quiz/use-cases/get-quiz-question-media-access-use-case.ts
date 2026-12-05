import { Inject, Injectable } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { MEDIA_ERROR_DEFINITIONS, MediaAccessIssuer, MediaErrorCode } from '@pleey/backend-media/contracts';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { ProjectAccessService } from '@pleey/backend-workspaces/api';
import { Capability } from '@pleey/domain/capabilities';
import { type UserId } from '@pleey/domain/identity';
import type { MediaAccessGrant } from '@pleey/domain/media';
import { QuizNotFoundError } from '../../../../domain/types/quiz/errors/index.js';
import {
  type QuizManagementRepository,
  QuizManagementRepositoryProvider,
} from '../../../../domain/types/quiz/ports/quiz-management.repository.js';
import {
  type QuizQuestionRepository,
  QuizQuestionRepositoryProvider,
} from '../../../../domain/types/quiz/ports/quiz-question.repository.js';

@Injectable()
export class GetQuizQuestionMediaAccessUseCase {
  constructor(
    @Inject(QuizManagementRepositoryProvider) private readonly quizzes: QuizManagementRepository,
    @Inject(QuizQuestionRepositoryProvider) private readonly questions: QuizQuestionRepository,
    private readonly accessGuard: ProjectAccessService,
    private readonly issuer: MediaAccessIssuer,
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
  ) {}

  async execute(assetId: string, userId: UserId): Promise<MediaAccessGrant> {
    this.capabilities.require(Capability.MEDIA);
    const question = await this.questions.findByMediaAssetId(assetId);
    if (!question) throw createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.MEDIA_UNAVAILABLE], { assetId });
    const quiz = await this.quizzes.findById(question.quizId);
    if (!quiz) throw new QuizNotFoundError({ quizId: question.quizId });
    await this.accessGuard.assertCanManageProject(quiz.projectId, userId);
    return this.issuer.issue(assetId);
  }
}
