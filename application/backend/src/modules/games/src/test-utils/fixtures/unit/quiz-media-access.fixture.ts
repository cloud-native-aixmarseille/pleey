import { backendTestIdentifiers } from '@pleey/backend-primitives/testing';
import { ProjectAccessService } from '@pleey/backend-workspaces/application';
import {
  OrganizationMember,
  type OrganizationMemberRepository,
  Project,
  type ProjectRepository,
} from '@pleey/backend-workspaces/domain';
import { createWorkspacePermissionServices } from '@pleey/backend-workspaces/testing';
import { QuizQuestionKind as QuizQuestionType } from '@pleey/domain/game';
import { OrganizationRole } from '@pleey/domain/organization';
import { vi } from 'vitest';
import { QuizQuestionIdentifier } from '../../../application/types/quiz/services/quiz-question-identifier.js';
import { GetQuizQuestionMediaAccessUseCase } from '../../../application/types/quiz/use-cases/get-quiz-question-media-access-use-case.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import { Quiz } from '../../../domain/types/quiz/entities/quiz.js';
import { QuizQuestion } from '../../../domain/types/quiz/entities/quiz-question.js';
import { type QuizManagementRepository } from '../../../domain/types/quiz/ports/quiz-management.repository.js';
import { type QuizQuestionRepository } from '../../../domain/types/quiz/ports/quiz-question.repository.js';

export class QuizMediaAccessFixture {
  readonly userId = backendTestIdentifiers.user(1);
  readonly assetId = backendTestIdentifiers.media(20);
  readonly quizId = new GameTypeIdentifier().parse(backendTestIdentifiers.game(5));
  readonly project = new Project(
    backendTestIdentifiers.project(1),
    'Project',
    null,
    backendTestIdentifiers.organization(1),
    new Date('2026-09-28T00:00:00Z'),
  );
  readonly quiz = new Quiz(
    this.quizId,
    backendTestIdentifiers.game(6),
    this.project.id,
    'Quiz',
    null,
    new Date('2026-09-28T00:00:00Z'),
    1,
  );
  readonly question = new QuizQuestion(
    new QuizQuestionIdentifier().parse(backendTestIdentifiers.partyStage(10)),
    this.quizId,
    0,
    'Question',
    QuizQuestionType.Multiple,
    20,
    100,
    [],
    { id: this.assetId, mimeType: 'image/webp', uri: 'https://delivery.example.test/quiz/asset.webp' },
  );
  readonly member = new OrganizationMember(
    backendTestIdentifiers.organizationMember(1),
    this.project.organizationId,
    this.userId,
    'Editor',
    OrganizationRole.MEMBER,
    new Date('2026-09-28T00:00:00Z'),
  );
  readonly grant = {
    id: this.assetId,
    mimeType: 'image/webp',
    uri: 'https://delivery.example.test/quiz/asset.webp?X-Amz-Signature=signature',
    expiresAt: '2026-09-28T00:05:00.000Z',
  };
  readonly findQuestion = vi.fn().mockResolvedValue(this.question);
  readonly findQuiz = vi.fn().mockResolvedValue(this.quiz);
  readonly findProject = vi.fn().mockResolvedValue(this.project);
  readonly findMember = vi.fn().mockResolvedValue(this.member);
  readonly issuer = { issue: vi.fn().mockResolvedValue(this.grant) };
  readonly useCase = new GetQuizQuestionMediaAccessUseCase(
    { findById: this.findQuiz } as unknown as QuizManagementRepository,
    { findByMediaAssetId: this.findQuestion } as unknown as QuizQuestionRepository,
    new ProjectAccessService(
      { findById: this.findProject } as unknown as ProjectRepository,
      createWorkspacePermissionServices({
        findByOrganizationAndUser: this.findMember,
      } as unknown as OrganizationMemberRepository).membershipAccess,
    ),
    this.issuer,
  );
}
