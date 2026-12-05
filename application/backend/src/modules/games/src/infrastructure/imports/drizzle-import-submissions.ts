import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  importSubmissions,
  organizationMembers,
  organizations,
  projects,
  stagedFiles,
  users,
} from '@pleey/backend-database/schema';
import { FileReference } from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { UserIdentifier } from '@pleey/backend-identity/api';
import { jobTransaction, PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { ProjectIdentifier } from '@pleey/backend-workspaces/api';
import { GameType } from '@pleey/domain/game';
import { ProcessingStatus } from '@pleey/domain/processing';
import { and, eq } from 'drizzle-orm';
import { ImportSubmissionIdentifier } from '../../application/imports/import-submission-identifier.js';
import {
  type ImportPublication,
  ImportSubmissionStore,
} from '../../application/imports/ports/import-submission-store.js';
import { GameTypeParser } from '../../application/types/shared/services/game-type-parser.js';
import type {
  ImportFailureDetails,
  ImportInput,
  ImportSubmission,
  ImportSubmissionId,
  ImportSubmissionRequest,
} from '../../domain/imports/entities/import-submission.js';
import { ImportSubmissionErrorCode } from '../../domain/imports/enums/import-submission-error-code.enum.js';
import { ImportSubmissionError } from '../../domain/imports/errors/import-submission.error.js';
import { ImportSubmissionPolicy } from '../../domain/imports/services/import-submission-policy.js';
import { DrizzlePredictionManagementRepository } from '../types/prediction/drizzle-prediction-management.repository.js';
import { DrizzleQuizManagementRepository } from '../types/quiz/drizzle-quiz-management.repository.js';
import { IMPORT_QUEUE } from './import-queue.js';

@Injectable()
export class DrizzleImportSubmissions extends ImportSubmissionStore {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(PgBoss) private readonly jobs: PgBoss,
    private readonly staging: DrizzleFileStaging,
    private readonly policy: ImportSubmissionPolicy,
    private readonly identifiers: ImportSubmissionIdentifier,
    private readonly users: UserIdentifier,
    private readonly projects: ProjectIdentifier,
    private readonly types: GameTypeParser,
    private readonly quizzes: DrizzleQuizManagementRepository,
    private readonly predictions: DrizzlePredictionManagementRepository,
  ) {
    super();
  }

  async accept(request: ImportSubmissionRequest, input: ImportInput): Promise<ImportSubmission> {
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          request.userId,
          request.projectId,
          request.gameType,
          request.title,
          request.description,
          request.fileName,
          input.sha256,
          input.size,
        ]),
      )
      .digest('hex');
    return this.database.transaction(async (transaction) => {
      await this.authorize(transaction, request.projectId, request.userId);
      const [created] = await transaction
        .insert(importSubmissions)
        .values({
          ...request,
          inputReference: input.reference,
          inputSha256: input.sha256,
          semanticFingerprint: fingerprint,
        })
        .onConflictDoNothing()
        .returning();
      if (!created) {
        const [existing] = await transaction
          .select()
          .from(importSubmissions)
          .where(eq(importSubmissions.id, request.id));
        if (!existing) throw new OperationalError('IMPORT_RECEIPT_UNAVAILABLE');
        this.policy.assertSameRequest(existing.semanticFingerprint, fingerprint);
        return this.hydrate(transaction, existing);
      }
      await this.staging.retain(transaction, { ...input, reference: new FileReference(input.reference) });
      const job = await this.jobs.send(
        IMPORT_QUEUE,
        { version: 1, submissionId: request.id },
        { id: request.id, db: jobTransaction(transaction) },
      );
      if (!job) throw new OperationalError('IMPORT_JOB_ACCEPTANCE_FAILED');
      return this.hydrate(transaction, created);
    });
  }

  async find(id: ImportSubmissionId): Promise<ImportSubmission | null> {
    const [record] = await this.database.select().from(importSubmissions).where(eq(importSubmissions.id, id));
    return record ? this.hydrate(this.database, record) : null;
  }

  async begin(id: ImportSubmissionId): Promise<ImportSubmission | null> {
    return this.database.transaction(async (transaction) => {
      const [scope] = await transaction.select().from(importSubmissions).where(eq(importSubmissions.id, id));
      if (!scope || this.policy.isTerminal(scope.status)) return null;
      await this.authorize(transaction, scope.projectId, scope.userId);
      const [record] = await transaction
        .select()
        .from(importSubmissions)
        .where(eq(importSubmissions.id, id))
        .for('update');
      if (!record || this.policy.isTerminal(record.status)) return null;
      await transaction
        .update(importSubmissions)
        .set({ status: ProcessingStatus.PROCESSING })
        .where(eq(importSubmissions.id, id));
      return this.hydrate(transaction, { ...record, status: ProcessingStatus.PROCESSING });
    });
  }

  async publish(id: ImportSubmissionId, publication: ImportPublication): Promise<ImportSubmission> {
    return this.database.transaction(async (transaction) => {
      // Match acceptance's scope-before-receipt lock order to avoid needless contention on retries.
      const [scope] = await transaction.select().from(importSubmissions).where(eq(importSubmissions.id, id));
      if (!scope) throw new ImportSubmissionError(ImportSubmissionErrorCode.NOT_FOUND);
      await this.authorize(transaction, scope.projectId, scope.userId);
      const [record] = await transaction
        .select()
        .from(importSubmissions)
        .where(eq(importSubmissions.id, id))
        .for('update');
      if (this.policy.isTerminal(record.status)) return this.hydrate(transaction, record);
      this.policy.assertSameRequest(record.gameType, publication.gameType);
      const data = {
        projectId: this.projects.parse(record.projectId),
        title: record.title,
        description: record.description,
      };
      const resource =
        publication.gameType === GameType.Quiz
          ? await this.quizzes.createWithinTransaction(transaction, { ...data, questions: publication.questions })
          : await this.predictions.createWithinTransaction(transaction, { ...data, prompts: publication.prompts });
      const [completed] = await transaction
        .update(importSubmissions)
        .set({
          status: ProcessingStatus.SUCCEEDED,
          resultGameId: resource.gameId,
          resultDefinitionId: resource.id,
          completedAt: new Date(),
        })
        .where(eq(importSubmissions.id, id))
        .returning();
      await this.staging.release(transaction, new FileReference(record.inputReference));
      return this.hydrate(transaction, completed);
    });
  }

  async fail(id: ImportSubmissionId, code: string, details?: ImportFailureDetails): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const [record] = await transaction
        .select()
        .from(importSubmissions)
        .where(eq(importSubmissions.id, id))
        .for('update');
      if (!record || this.policy.isTerminal(record.status)) return;
      await transaction
        .update(importSubmissions)
        .set({
          status: ProcessingStatus.FAILED,
          failureCode: code,
          failureDetails: details ?? null,
          completedAt: new Date(),
        })
        .where(eq(importSubmissions.id, id));
      await this.staging.release(transaction, new FileReference(record.inputReference));
    });
  }

  private async authorize(transaction: DatabaseTransaction, projectId: string, userId: string): Promise<void> {
    const [project] = await transaction
      .select({ organizationId: projects.organizationId, deletedAt: projects.deletedAt })
      .from(projects)
      .where(eq(projects.id, projectId));
    const [organization] = project
      ? await transaction
          .select({ deletedAt: organizations.deletedAt })
          .from(organizations)
          .where(eq(organizations.id, project.organizationId))
          .for('update')
      : [];
    // Re-read under the same organization lock used by deletion, relocation and membership changes.
    const [currentProject] = await transaction
      .select({ organizationId: projects.organizationId, deletedAt: projects.deletedAt })
      .from(projects)
      .where(eq(projects.id, projectId));
    const [account] = await transaction
      .select({ deletedAt: users.deletedAt, banned: users.banned, anonymous: users.isAnonymous })
      .from(users)
      .where(eq(users.id, userId))
      .for('share');
    const [membership] = project
      ? await transaction
          .select({ deletedAt: organizationMembers.deletedAt })
          .from(organizationMembers)
          .where(
            and(eq(organizationMembers.organizationId, project.organizationId), eq(organizationMembers.userId, userId)),
          )
          .for('share')
      : [];
    this.policy.assertAccess({
      lockedOrganizationId: project?.organizationId ?? null,
      project: currentProject ?? null,
      organization: organization ?? null,
      account: account ?? null,
      membership: membership ?? null,
    });
  }

  private async hydrate(
    database: Database | DatabaseTransaction,
    record: typeof importSubmissions.$inferSelect,
  ): Promise<ImportSubmission> {
    const [input] = await database
      .select({ size: stagedFiles.size, contentType: stagedFiles.contentType })
      .from(stagedFiles)
      .where(eq(stagedFiles.reference, record.inputReference));
    if (!input || input.size === null) throw new OperationalError('IMPORT_INPUT_METADATA_UNAVAILABLE');
    return {
      id: this.identifiers.parse(record.id),
      userId: this.users.parse(record.userId),
      projectId: this.projects.parse(record.projectId),
      gameType: this.types.parse(record.gameType),
      title: record.title,
      description: record.description,
      fileName: record.fileName,
      input: {
        reference: record.inputReference,
        sha256: record.inputSha256,
        size: input.size,
        contentType: input.contentType,
      },
      status: record.status,
      resultGameId: record.resultGameId,
      resultDefinitionId: record.resultDefinitionId,
      failureCode: record.failureCode,
      failureDetails: record.failureDetails,
      createdAt: record.createdAt,
      completedAt: record.completedAt,
    };
  }
}
