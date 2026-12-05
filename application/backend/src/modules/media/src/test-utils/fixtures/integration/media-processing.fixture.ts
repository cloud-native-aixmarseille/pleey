import {
  games,
  organizationMembers,
  organizations,
  projects,
  questions,
  quizzes,
  users,
} from '@pleey/backend-database/schema';
import { NativeDatabaseFixture, type TestDatabase } from '@pleey/backend-database/testing';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { FileStorageFixture } from '@pleey/backend-file-storage/testing';
import { JobClientMode, type PgBoss } from '@pleey/backend-jobs/runtime';
import { createTestJobClient } from '@pleey/backend-jobs/testing';
import { GameType, QuizQuestionKind } from '@pleey/domain/game';
import type { UserId } from '@pleey/domain/identity';
import { MediaProcessingPurpose } from '@pleey/domain/media';
import { type OrganizationId, OrganizationRole } from '@pleey/domain/organization';
import { v7 as uuidv7 } from 'uuid';
import { vi } from 'vitest';
import { MediaProcessingSubmissionIdentifier } from '../../../application/processing/media-processing-submission-identifier.js';
import { MediaOutputPolicy } from '../../../domain/processing/media-output-policy.js';
import { MediaProcessingPolicy } from '../../../domain/processing/media-processing-policy.js';
import type { MediaSubmissionRequest } from '../../../domain/processing/media-processing-submission.js';
import { DrizzleMediaAssetLifecycle } from '../../../infrastructure/drizzle-media-asset-lifecycle.js';
import { mediaJobQueues } from '../../../infrastructure/media-job-queues.js';
import { DrizzleMediaProcessingSubmissions } from '../../../infrastructure/processing/drizzle-media-processing-submissions.js';
import { StoredMediaProcessingFiles } from '../../../infrastructure/processing/stored-media-processing-files.js';

export class MediaProcessingFixture {
  readonly staging: DrizzleFileStaging;
  readonly submissions: DrizzleMediaProcessingSubmissions;
  readonly inputs: StoredMediaProcessingFiles;
  readonly membership = { canManageOrganization: vi.fn().mockReturnValue(true) };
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
      new MediaProcessingPolicy(this.membership),
      new MediaProcessingSubmissionIdentifier(),
      new DrizzleMediaAssetLifecycle(),
      new MediaOutputPolicy(),
    );
  }
  static async open(serverUrl?: string, native = new NativeDatabaseFixture()): Promise<MediaProcessingFixture> {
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
      return new MediaProcessingFixture(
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
  request(purpose = MediaProcessingPurpose.QUESTION): MediaSubmissionRequest {
    return {
      id: new MediaProcessingSubmissionIdentifier().parse(uuidv7()),
      userId: this.userId,
      target:
        purpose === MediaProcessingPurpose.QUESTION
          ? { purpose, questionId: this.questionId }
          : { purpose, organizationId: this.organizationId },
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
    );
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
