import { organizationMembers, projects, stagedFiles } from '@pleey/backend-database/schema';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { FileStorageFixture } from '@pleey/backend-file-storage/testing';
import { UserIdentifier } from '@pleey/backend-identity/api';
import { JobClientMode, type PgBoss, SubmissionDeliveryRecovery } from '@pleey/backend-jobs/runtime';
import { createTestJobClient } from '@pleey/backend-jobs/testing';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import { createWorkspacePublicationAccess } from '@pleey/backend-workspaces/testing';
import { GameType } from '@pleey/domain/game';
import { OrganizationRole } from '@pleey/domain/organization';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { ImportSubmissionIdentifier } from '../../../application/imports/import-submission-identifier.js';
import { FailImportUseCase } from '../../../application/imports/use-cases/fail-import-use-case.js';
import { GameTypeParser } from '../../../application/types/shared/services/game-type-parser.js';
import type { ImportSubmissionRequest } from '../../../domain/imports/entities/import-submission.js';
import { ImportSubmissionPolicy } from '../../../domain/imports/services/import-submission-policy.js';
import { DrizzleImportSubmissions } from '../../../infrastructure/imports/drizzle-import-submissions.js';
import { ImportDeliveryRecovery } from '../../../infrastructure/imports/import-delivery-recovery.js';
import { importFailureQueue, importQueue } from '../../../infrastructure/imports/import-queue.js';
import { GamePersistenceFixture } from './game-persistence.fixture.js';

export class ImportSubmissionFixture {
  readonly staging: DrizzleFileStaging;
  readonly submissions: DrizzleImportSubmissions;
  private constructor(
    readonly games: GamePersistenceFixture,
    readonly files: FileStorageFixture,
    readonly jobs: PgBoss,
  ) {
    this.staging = new DrizzleFileStaging(games.database, files.storage);
    this.submissions = new DrizzleImportSubmissions(
      games.database,
      jobs,
      this.staging,
      new ImportSubmissionPolicy(),
      new ImportSubmissionIdentifier(),
      new UserIdentifier(),
      new ProjectIdentifier(),
      new GameTypeParser(),
      games.quizzes,
      games.predictions,
      createWorkspacePublicationAccess(),
    );
  }

  static async open(serverUrl?: string): Promise<ImportSubmissionFixture> {
    const games = await GamePersistenceFixture.open(serverUrl);
    const files = await FileStorageFixture.create();
    const jobs = createTestJobClient(games.database, {
      mode: JobClientMode.MIGRATION,
      instanceName: 'import-qualification',
    });
    try {
      jobs.on('error', () => undefined);
      await jobs.start();
      await jobs.createQueue(importFailureQueue.name, importFailureQueue.options);
      await jobs.createQueue(importQueue.name, importQueue.options);
      const [project] = await games.database.select().from(projects).where(eq(projects.id, games.projectId));
      await games.database
        .insert(organizationMembers)
        .values({ organizationId: project.organizationId, userId: games.hostId, role: OrganizationRole.OWNER });
      return new ImportSubmissionFixture(games, files, jobs);
    } catch (error) {
      await jobs.stop();
      await files.dispose();
      await games.close();
      throw error;
    }
  }

  recovery() {
    return new ImportDeliveryRecovery(
      this.games.database,
      new SubmissionDeliveryRecovery(this.jobs),
      new ImportSubmissionIdentifier(),
      new ImportSubmissionPolicy(),
      new FailImportUseCase(this.submissions),
    );
  }

  request(overrides: Partial<ImportSubmissionRequest> = {}): ImportSubmissionRequest {
    return {
      id: new ImportSubmissionIdentifier().parse(uuidv7()),
      userId: this.games.hostId,
      projectId: this.games.projectId,
      gameType: GameType.Quiz,
      title: 'Imported game',
      description: null,
      fileName: 'questions.csv',
      ...overrides,
    };
  }

  async input(content?: Uint8Array) {
    const file = await this.staging.upload(this.files.source(content), {
      maximumBytes: 1024 * 1024,
      contentType: 'application/octet-stream',
    });
    return {
      reference: file.reference.value,
      size: file.size,
      sha256: file.sha256,
      contentType: 'application/octet-stream',
    };
  }

  async expireInput(reference: string): Promise<void> {
    await this.games.database
      .update(stagedFiles)
      .set({ expiresAt: new Date(0) })
      .where(eq(stagedFiles.reference, reference));
  }

  async close() {
    try {
      await this.jobs.stop();
    } finally {
      try {
        await this.games.close();
      } finally {
        await this.files.dispose();
      }
    }
  }
}
