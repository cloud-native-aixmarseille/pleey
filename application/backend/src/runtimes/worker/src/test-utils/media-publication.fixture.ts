import {
  games,
  organizationMembers,
  organizations,
  parties,
  partyMediaAssets,
  projects,
  questions,
  quizzes,
  users,
} from '@pleey/backend-database/schema';
import { NativeDatabaseFixture, type TestDatabase } from '@pleey/backend-database/testing';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { FileStorageFixture } from '@pleey/backend-file-storage/testing';
import { QuestionMediaPolicy } from '@pleey/backend-games/domain';
import { DrizzleQuestionMediaPublication, DrizzleQuestionMediaReferences } from '@pleey/backend-games/persistence';
import { JobClientMode, type PgBoss } from '@pleey/backend-jobs/runtime';
import { createTestJobClient } from '@pleey/backend-jobs/testing';
import { MediaProcessingSubmissionIdentifier } from '@pleey/backend-media/application';
import type { MediaSubmissionRequest } from '@pleey/backend-media/contracts';
import { MediaOutputPolicy, MediaProcessingPolicy } from '@pleey/backend-media/contracts';
import {
  DrizzleMediaAssetLifecycle,
  DrizzleMediaProcessingSubmissions,
  mediaJobQueues,
  StoredMediaProcessingFiles,
} from '@pleey/backend-media/infrastructure';
import { MediaAssetReferences, MediaPublications } from '@pleey/backend-media/persistence';
import { DrizzlePartyMediaReferences } from '@pleey/backend-parties/persistence';
import { ThemeMediaPolicy } from '@pleey/backend-themes/domain';
import { DrizzleThemeMediaPublication, DrizzleThemeMediaReferences } from '@pleey/backend-themes/persistence';
import { createWorkspacePublicationAccess } from '@pleey/backend-workspaces/testing';
import { GameType, QuestionMediaTarget, QuizQuestionKind } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { type OrganizationId, OrganizationRole } from '@pleey/domain/organization';
import { DEFAULT_PARTY_SETTINGS } from '@pleey/domain/party';
import { ThemeMediaTarget } from '@pleey/domain/theme';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';

export class MediaPublicationFixture {
  readonly staging: DrizzleFileStaging;
  readonly submissions: DrizzleMediaProcessingSubmissions;
  readonly inputs: StoredMediaProcessingFiles;
  readonly references = new MediaAssetReferences([
    new DrizzleQuestionMediaReferences(),
    new DrizzleThemeMediaReferences(),
    new DrizzlePartyMediaReferences(),
  ]);
  private constructor(
    private readonly native: NativeDatabaseFixture,
    readonly database: TestDatabase,
    readonly files: FileStorageFixture,
    readonly jobs: PgBoss,
    readonly userId: UserId,
    readonly organizationId: OrganizationId,
    readonly questionId: string,
  ) {
    this.staging = new DrizzleFileStaging(database, files.storage);
    this.inputs = new StoredMediaProcessingFiles(this.staging, files.storage);
    this.submissions = new DrizzleMediaProcessingSubmissions(
      database,
      jobs,
      this.staging,
      new MediaProcessingPolicy(),
      new MediaProcessingSubmissionIdentifier(),
      new DrizzleMediaAssetLifecycle(this.references),
      new MediaOutputPolicy(),
      new MediaPublications([
        new DrizzleQuestionMediaPublication(createWorkspacePublicationAccess(), new QuestionMediaPolicy()),
        new DrizzleThemeMediaPublication(createWorkspacePublicationAccess(), new ThemeMediaPolicy()),
      ]),
    );
  }
  static async open(serverUrl?: string, native = new NativeDatabaseFixture()): Promise<MediaPublicationFixture> {
    const files = await FileStorageFixture.create();
    const database = await native.open(serverUrl);
    const jobs = createTestJobClient(database, {
      mode: JobClientMode.MIGRATION,
      instanceName: 'media-processing-test',
    });
    try {
      jobs.on('error', () => undefined);
      await jobs.start();
      for (const queue of mediaJobQueues) await jobs.createQueue(queue.name, queue.options);
      const [organization] = await database.insert(organizations).values({ name: 'Media group' }).returning();
      const [user] = await database
        .insert(users)
        .values({ username: 'Editor', email: 'editor@example.test' })
        .returning();
      await database
        .insert(organizationMembers)
        .values({ organizationId: organization.id, userId: user.id, role: OrganizationRole.OWNER });
      const [project] = await database
        .insert(projects)
        .values({ name: 'Media project', organizationId: organization.id })
        .returning();
      const [game] = await database
        .insert(games)
        .values({ title: 'Media game', type: GameType.Quiz, projectId: project.id })
        .returning();
      const [quiz] = await database.insert(quizzes).values({ gameId: game.id }).returning();
      const [question] = await database
        .insert(questions)
        .values({ quizId: quiz.id, questionText: 'Question', type: QuizQuestionKind.Multiple, position: 0 })
        .returning();
      return new MediaPublicationFixture(
        native,
        database,
        files,
        jobs,
        user.id as UserId,
        organization.id as OrganizationId,
        question.id,
      );
    } catch (error) {
      await jobs.stop();
      await native.close();
      await files.dispose();
      throw error;
    }
  }
  request(purpose: QuestionMediaTarget | ThemeMediaTarget = QuestionMediaTarget.QUESTION): MediaSubmissionRequest {
    return {
      id: new MediaProcessingSubmissionIdentifier().parse(uuidv7()),
      userId: this.userId,
      target:
        purpose === QuestionMediaTarget.QUESTION
          ? { kind: purpose, resourceId: this.questionId }
          : { kind: purpose, resourceId: this.organizationId },
    };
  }
  input(content = Buffer.from('private input')) {
    return this.inputs.stage(this.files.source(content), 'image/png', 1024);
  }
  output() {
    return this.inputs.prepareOutput(
      {
        content: Buffer.from('processed output'),
        mimeType: 'image/webp',
        extension: 'webp',
        width: 10,
        height: 10,
        durationSeconds: null,
      },
      new AbortController().signal,
      new MediaOutputPolicy().maximumOutputBytes(new QuestionMediaPolicy().profile),
    );
  }
  async pinMedia(assetId: string): Promise<void> {
    const [quiz] = await this.database
      .select({ gameId: quizzes.gameId })
      .from(quizzes)
      .innerJoin(questions, eq(questions.quizId, quizzes.id))
      .where(eq(questions.id, this.questionId));
    const [party] = await this.database
      .insert(parties)
      .values({
        gameId: quiz.gameId,
        hostId: this.userId,
        pin: '123456',
        settings: DEFAULT_PARTY_SETTINGS,
        themeDocument: {},
      })
      .returning();
    await this.database.insert(partyMediaAssets).values({ partyId: party.id, mediaAssetId: assetId });
  }
  async close() {
    try {
      await this.jobs.stop();
    } finally {
      try {
        await this.native.close();
      } finally {
        await this.files.dispose();
      }
    }
  }
}
