import {
  DatabaseMediaAssetStatus,
  mediaAssets,
  organizationMembers,
  organizations,
  projects,
  users,
} from '@pleey/backend-database/schema';
import type { TestDatabase } from '@pleey/backend-database/testing';
import { NativeDatabaseFixture } from '@pleey/backend-database/testing';
import {
  DrizzleMediaAssetLifecycle,
  type MediaAssetReferenceReader,
  MediaAssetReferences,
} from '@pleey/backend-media/persistence';
import { PaginationQueryNormalizer } from '@pleey/backend-primitives/pagination';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import { createWorkspacePublicationAccess } from '@pleey/backend-workspaces/testing';
import { SelectableOption } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { OrganizationRole } from '@pleey/domain/organization';
import type { ProjectId } from '@pleey/domain/project';
import { GameIdentifier } from '../../../application/shared/services/identifiers/game-identifier.js';
import { PredictionPromptIdentifier } from '../../../application/types/prediction/services/prediction-prompt-identifier.js';
import { PredictionSelectableOptionIdentifier } from '../../../application/types/prediction/services/prediction-selectable-option-identifier.js';
import { QuizQuestionIdentifier } from '../../../application/types/quiz/services/quiz-question-identifier.js';
import { QuizSelectableOptionIdentifier } from '../../../application/types/quiz/services/quiz-selectable-option-identifier.js';
import { GameTypeIdentifier } from '../../../application/types/shared/services/game-type-identifier.js';
import type { PredictionPromptMutationData } from '../../../domain/types/prediction/ports/prediction-prompt.repository.js';
import { QuizQuestionType } from '../../../domain/types/quiz/entities/quiz-question.js';
import type { QuizQuestionMutationData } from '../../../domain/types/quiz/ports/quiz-question.repository.js';
import { DrizzleQuestionMediaReferences } from '../../../infrastructure/drizzle-question-media-references.js';
import { DrizzleGameCatalogAdapter } from '../../../infrastructure/management/drizzle-game-catalog.adapter.js';
import { DrizzlePredictionManagementRepository } from '../../../infrastructure/types/prediction/drizzle-prediction-management.repository.js';
import { DrizzlePredictionPromptRepository } from '../../../infrastructure/types/prediction/drizzle-prediction-prompt.repository.js';
import { DrizzleQuizManagementRepository } from '../../../infrastructure/types/quiz/drizzle-quiz-management.repository.js';
import { DrizzleQuizQuestionRepository } from '../../../infrastructure/types/quiz/drizzle-quiz-question.repository.js';
import { SelectableOptionMapper } from '../../../infrastructure/types/shared/selectable-option-mapper.js';

export class GamePersistenceFixture {
  readonly quizzes: DrizzleQuizManagementRepository;
  readonly questions: DrizzleQuizQuestionRepository;
  readonly predictions: DrizzlePredictionManagementRepository;
  readonly prompts: DrizzlePredictionPromptRepository;
  readonly catalog: DrizzleGameCatalogAdapter;

  private constructor(
    private readonly native: NativeDatabaseFixture,
    readonly database: TestDatabase,
    readonly projectId: ProjectId,
    readonly hostId: UserId,
    references: readonly MediaAssetReferenceReader[],
  ) {
    const gameIds = new GameIdentifier();
    const typeIds = new GameTypeIdentifier();
    const projectIds = new ProjectIdentifier();
    const pagination = new PaginationQueryNormalizer();
    const options = new SelectableOptionMapper();
    const access = createWorkspacePublicationAccess();
    this.quizzes = new DrizzleQuizManagementRepository(database, access, gameIds, typeIds, projectIds);
    this.predictions = new DrizzlePredictionManagementRepository(database, access, gameIds, typeIds, projectIds);
    this.questions = new DrizzleQuizQuestionRepository(
      database,
      access,
      typeIds,
      new QuizQuestionIdentifier(),
      new QuizSelectableOptionIdentifier(),
      options,
      pagination,
      new DrizzleMediaAssetLifecycle(new MediaAssetReferences([new DrizzleQuestionMediaReferences(), ...references])),
    );
    this.prompts = new DrizzlePredictionPromptRepository(
      database,
      access,
      typeIds,
      new PredictionPromptIdentifier(),
      new PredictionSelectableOptionIdentifier(),
      options,
      pagination,
    );
    this.catalog = new DrizzleGameCatalogAdapter(database, gameIds, typeIds, pagination);
  }

  static async open(
    serverUrl?: string,
    references: readonly MediaAssetReferenceReader[] = [],
  ): Promise<GamePersistenceFixture> {
    const native = new NativeDatabaseFixture();
    const database = await native.open(serverUrl);
    try {
      const [organization] = await database.insert(organizations).values({ name: 'Authoring' }).returning();
      const [project] = await database
        .insert(projects)
        .values({ organizationId: organization.id, name: 'Project' })
        .returning();
      const [host] = await database.insert(users).values({ username: 'Host', email: 'host@example.test' }).returning();
      await database.insert(organizationMembers).values({
        organizationId: organization.id,
        userId: host.id,
        role: OrganizationRole.OWNER,
      });
      return new GamePersistenceFixture(
        native,
        database,
        new ProjectIdentifier().parse(project.id),
        host.id as UserId,
        references,
      );
    } catch (error) {
      await native.close();
      throw error;
    }
  }

  question(overrides: Partial<QuizQuestionMutationData> = {}): QuizQuestionMutationData {
    return {
      questionText: 'Question',
      type: QuizQuestionType.Multiple,
      timeLimit: 20,
      points: 100,
      answers: [new SelectableOption(null, 'Answer', 0, true)],
      ...overrides,
    };
  }

  prompt(overrides: Partial<PredictionPromptMutationData> = {}): PredictionPromptMutationData {
    return {
      promptText: 'Prompt',
      timeLimit: 20,
      points: 100,
      options: [new SelectableOption(null, 'Option', 0, true)],
      ...overrides,
    };
  }

  async asset(name: string) {
    const [asset] = await this.database
      .insert(mediaAssets)
      .values({
        objectKey: name,
        uri: `s3://assets/${name}`,
        mimeType: 'image/png',
        byteSize: 1,
        status: DatabaseMediaAssetStatus.READY,
      })
      .returning();
    return asset;
  }

  close(): Promise<void> {
    return this.native.close();
  }
}
