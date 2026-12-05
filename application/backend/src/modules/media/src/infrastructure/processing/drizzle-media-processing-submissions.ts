import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  DatabaseMediaAssetStatus,
  games,
  mediaAssets,
  mediaProcessingSubmissions,
  organizationMembers,
  organizations,
  projects,
  questions,
  quizzes,
  stagedFiles,
  themeAssets,
  users,
} from '@pleey/backend-database/schema';
import { FileReference } from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { jobTransaction, PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { UserId } from '@pleey/domain/identity';
import { MediaProcessingErrorCode, MediaProcessingPurpose } from '@pleey/domain/media';
import type { OrganizationId, OrganizationRole } from '@pleey/domain/organization';
import { ProcessingStatus } from '@pleey/domain/processing';
import { and, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { MediaProcessingStore } from '../../application/processing/media-processing-store.js';
import { MediaProcessingSubmissionIdentifier } from '../../application/processing/media-processing-submission-identifier.js';
import { MediaOutputPolicy } from '../../domain/processing/media-output-policy.js';
import { MediaProcessingError } from '../../domain/processing/media-processing-error.js';
import { MediaProcessingPolicy } from '../../domain/processing/media-processing-policy.js';
import type {
  MediaProcessingInput,
  MediaProcessingOutput,
  MediaProcessingSubmission,
  MediaProcessingSubmissionId,
  MediaProcessingTarget,
  MediaSubmissionRequest,
} from '../../domain/processing/media-processing-submission.js';
import { DrizzleMediaAssetLifecycle } from '../drizzle-media-asset-lifecycle.js';
import { MEDIA_PROCESSING_QUEUE } from '../media-job-queues.js';

@Injectable()
export class DrizzleMediaProcessingSubmissions extends MediaProcessingStore {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(PgBoss) private readonly jobs: PgBoss,
    private readonly staging: DrizzleFileStaging,
    private readonly policy: MediaProcessingPolicy,
    private readonly identifiers: MediaProcessingSubmissionIdentifier,
    private readonly lifecycle: DrizzleMediaAssetLifecycle,
    private readonly outputPolicy: MediaOutputPolicy,
  ) {
    super();
  }

  async assertAccess(target: MediaProcessingTarget, userId: UserId): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await this.lockScope(transaction, target, userId);
    });
  }
  async accept(
    request: MediaSubmissionRequest,
    fileName: string,
    input: MediaProcessingInput,
  ): Promise<MediaProcessingSubmission> {
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          request.userId,
          request.target.purpose,
          request.target.purpose === MediaProcessingPurpose.QUESTION
            ? request.target.questionId
            : request.target.organizationId,
          fileName,
          input.sha256,
          input.size,
          input.contentType,
        ]),
      )
      .digest('hex');
    return this.database.transaction(async (transaction) => {
      const scope = await this.lockScope(transaction, request.target, request.userId);
      const [created] = await transaction
        .insert(mediaProcessingSubmissions)
        .values({
          id: request.id,
          userId: request.userId,
          organizationId: scope.organizationId,
          purpose: request.target.purpose,
          questionId: request.target.purpose === MediaProcessingPurpose.QUESTION ? request.target.questionId : null,
          fileName,
          inputReference: input.reference.value,
          inputSha256: input.sha256,
          semanticFingerprint: fingerprint,
        })
        .onConflictDoNothing()
        .returning();
      if (!created) {
        const [existing] = await transaction
          .select()
          .from(mediaProcessingSubmissions)
          .where(eq(mediaProcessingSubmissions.id, request.id));
        if (!existing) throw new OperationalError('MEDIA_SUBMISSION_RECEIPT_UNAVAILABLE');
        this.policy.assertSameRequest(existing.semanticFingerprint, fingerprint);
        if (existing.organizationId !== scope.organizationId)
          throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
        return this.hydrate(transaction, existing);
      }
      await this.staging.retain(transaction, input);
      if (request.target.purpose === MediaProcessingPurpose.QUESTION) {
        // Replacement takes effect at durable acceptance. Only that exact request may publish later.
        if (scope.question?.mediaProcessingSubmissionId) {
          await this.failWithinTransaction(
            transaction,
            scope.question.mediaProcessingSubmissionId,
            MediaProcessingErrorCode.SUPERSEDED,
          );
        }
        await transaction
          .update(questions)
          .set({ mediaProcessingSubmissionId: request.id })
          .where(eq(questions.id, request.target.questionId));
      }
      const accepted = await this.jobs.send(
        MEDIA_PROCESSING_QUEUE,
        { version: 1, submissionId: request.id },
        { id: request.id, db: jobTransaction(transaction) },
      );
      if (!accepted) throw new OperationalError('MEDIA_JOB_ACCEPTANCE_FAILED');
      return this.hydrate(transaction, created);
    });
  }
  async find(id: MediaProcessingSubmissionId): Promise<MediaProcessingSubmission | null> {
    const [row] = await this.database
      .select()
      .from(mediaProcessingSubmissions)
      .where(eq(mediaProcessingSubmissions.id, id));
    return row ? this.hydrate(this.database, row) : null;
  }
  async begin(id: MediaProcessingSubmissionId): Promise<MediaProcessingSubmission | null> {
    return this.database.transaction(async (transaction) => {
      const [initial] = await transaction
        .select()
        .from(mediaProcessingSubmissions)
        .where(eq(mediaProcessingSubmissions.id, id));
      if (!initial || this.policy.isTerminal(initial.status)) return null;
      const scope = await this.lockScope(transaction, this.target(initial), initial.userId, initial.organizationId);
      const [row] = await transaction
        .select()
        .from(mediaProcessingSubmissions)
        .where(eq(mediaProcessingSubmissions.id, id))
        .for('update');
      if (this.policy.isTerminal(row.status)) return null;
      if (row.purpose === MediaProcessingPurpose.QUESTION)
        this.policy.assertCurrentSubmission(scope.question?.mediaProcessingSubmissionId ?? null, id);
      await transaction
        .update(mediaProcessingSubmissions)
        .set({ status: ProcessingStatus.PROCESSING })
        .where(eq(mediaProcessingSubmissions.id, id));
      return this.hydrate(transaction, { ...row, status: ProcessingStatus.PROCESSING });
    });
  }
  async publish(id: MediaProcessingSubmissionId, output: MediaProcessingOutput): Promise<MediaProcessingSubmission> {
    return this.database.transaction(async (transaction) => {
      const [initial] = await transaction
        .select()
        .from(mediaProcessingSubmissions)
        .where(eq(mediaProcessingSubmissions.id, id));
      if (!initial) throw new MediaProcessingError(MediaProcessingErrorCode.NOT_FOUND);
      const scope = await this.lockScope(transaction, this.target(initial), initial.userId, initial.organizationId);
      const [row] = await transaction
        .select()
        .from(mediaProcessingSubmissions)
        .where(eq(mediaProcessingSubmissions.id, id))
        .for('update');
      if (this.policy.isTerminal(row.status)) return this.hydrate(transaction, row);
      if (row.purpose === MediaProcessingPurpose.QUESTION)
        this.policy.assertCurrentSubmission(scope.question?.mediaProcessingSubmissionId ?? null, id);
      this.outputPolicy.assert(row.purpose, output);
      await this.staging.retain(transaction, output);
      const assetId = uuidv7();
      await transaction.insert(mediaAssets).values({
        id: assetId,
        objectKey: output.reference.value,
        uri: `/api/media/${assetId}`,
        mimeType: output.contentType,
        byteSize: output.size,
        width: output.width,
        height: output.height,
        durationSeconds: output.durationSeconds,
        status: DatabaseMediaAssetStatus.READY,
      });
      if (row.purpose === MediaProcessingPurpose.QUESTION) {
        if (scope.question?.mediaAssetId) await this.lifecycle.retire(transaction, scope.question.mediaAssetId);
        await transaction
          .update(questions)
          .set({ mediaAssetId: assetId, mediaProcessingSubmissionId: null })
          .where(eq(questions.id, this.questionId(row)));
      } else {
        if (output.width === null || output.height === null)
          throw new OperationalError('MEDIA_OUTPUT_DIMENSIONS_MISSING');
        await transaction.insert(themeAssets).values({
          id: assetId,
          organizationId: row.organizationId,
          mediaAssetId: assetId,
          width: output.width,
          height: output.height,
        });
      }
      const [completed] = await transaction
        .update(mediaProcessingSubmissions)
        .set({ status: ProcessingStatus.SUCCEEDED, resultAssetId: assetId, completedAt: new Date() })
        .where(eq(mediaProcessingSubmissions.id, id))
        .returning();
      await this.staging.release(transaction, new FileReference(row.inputReference));
      return this.hydrate(transaction, completed);
    });
  }
  async fail(id: MediaProcessingSubmissionId, code: string): Promise<void> {
    await this.database.transaction((transaction) => this.failWithinTransaction(transaction, id, code));
  }
  private async failWithinTransaction(transaction: DatabaseTransaction, id: string, code: string): Promise<void> {
    const [row] = await transaction
      .select()
      .from(mediaProcessingSubmissions)
      .where(eq(mediaProcessingSubmissions.id, id))
      .for('update');
    if (!row || this.policy.isTerminal(row.status)) return;
    await transaction
      .update(mediaProcessingSubmissions)
      .set({ status: ProcessingStatus.FAILED, failureCode: code, completedAt: new Date() })
      .where(eq(mediaProcessingSubmissions.id, id));
    await this.staging.release(transaction, new FileReference(row.inputReference));
  }

  private async lockScope(
    transaction: DatabaseTransaction,
    target: MediaProcessingTarget,
    userId: string,
    expectedOrganization?: string,
  ) {
    const initial =
      target.purpose === MediaProcessingPurpose.QUESTION
        ? await this.questionScope(transaction, target.questionId)
        : null;
    const organizationId =
      expectedOrganization ??
      (target.purpose === MediaProcessingPurpose.QUESTION ? initial?.project.organizationId : target.organizationId);
    if (!organizationId) throw new MediaProcessingError(MediaProcessingErrorCode.ACCESS_REVOKED);
    const [organization] = await transaction
      .select({ deletedAt: organizations.deletedAt })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .for('update');
    if (initial) {
      await transaction.select({ id: games.id }).from(games).where(eq(games.id, initial.game.id)).for('update');
      await transaction
        .select({ id: questions.id })
        .from(questions)
        .where(eq(questions.id, initial.question.id))
        .for('update');
    }
    const current =
      target.purpose === MediaProcessingPurpose.QUESTION
        ? await this.questionScope(transaction, target.questionId)
        : null;
    const [account] = await transaction
      .select({
        deletedAt: users.deletedAt,
        banned: users.banned,
        anonymous: users.isAnonymous,
        username: users.username,
      })
      .from(users)
      .where(eq(users.id, userId))
      .for('share');
    const [membership] = await transaction
      .select()
      .from(organizationMembers)
      .where(and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.userId, userId)))
      .for('share');
    this.policy.assertAccess(target.purpose, {
      lockedOrganizationId: organizationId,
      organization: organization ?? null,
      account: account ?? null,
      membership: membership
        ? {
            ...membership,
            role: membership.role as OrganizationRole,
            username: account?.username ?? '',
            joinedAt: membership.joinedAt,
          }
        : null,
      target:
        target.purpose === MediaProcessingPurpose.QUESTION
          ? current
            ? {
                organizationId: current.project.organizationId,
                deletionDates: [
                  current.question.deletedAt,
                  current.quiz.deletedAt,
                  current.game.deletedAt,
                  current.project.deletedAt,
                ],
              }
            : null
          : { organizationId: target.organizationId, deletionDates: [] },
    });
    return { organizationId, question: current?.question ?? null };
  }
  private async questionScope(transaction: DatabaseTransaction, questionId: string) {
    const [row] = await transaction
      .select({ question: questions, quiz: quizzes, game: games, project: projects })
      .from(questions)
      .innerJoin(quizzes, eq(questions.quizId, quizzes.id))
      .innerJoin(games, eq(quizzes.gameId, games.id))
      .innerJoin(projects, eq(games.projectId, projects.id))
      .where(eq(questions.id, questionId));
    return row;
  }
  private questionId(row: typeof mediaProcessingSubmissions.$inferSelect): string {
    if (!row.questionId) throw new OperationalError('MEDIA_SUBMISSION_QUESTION_MISSING');
    return row.questionId;
  }
  private target(row: typeof mediaProcessingSubmissions.$inferSelect): MediaProcessingTarget {
    return row.purpose === MediaProcessingPurpose.QUESTION
      ? { purpose: row.purpose, questionId: this.questionId(row) }
      : { purpose: row.purpose, organizationId: row.organizationId as OrganizationId };
  }
  private async hydrate(
    database: Database | DatabaseTransaction,
    row: typeof mediaProcessingSubmissions.$inferSelect,
  ): Promise<MediaProcessingSubmission> {
    const [input] = await database.select().from(stagedFiles).where(eq(stagedFiles.reference, row.inputReference));
    if (!input || input.size === null) throw new OperationalError('MEDIA_INPUT_METADATA_UNAVAILABLE');
    return {
      id: this.identifiers.parse(row.id),
      userId: row.userId as UserId,
      organizationId: row.organizationId as OrganizationId,
      target: this.target(row),
      fileName: row.fileName,
      input: {
        reference: new FileReference(input.reference),
        sha256: row.inputSha256,
        size: input.size,
        contentType: input.contentType,
      },
      status: row.status,
      resultAssetId: row.resultAssetId,
      failureCode: row.failureCode,
      createdAt: row.createdAt,
      completedAt: row.completedAt,
    };
  }
}
