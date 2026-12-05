import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  DatabaseMediaAssetStatus,
  mediaAssets,
  mediaProcessingSubmissions,
  stagedFiles,
} from '@pleey/backend-database/schema';
import { FileReference } from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { jobTransaction, PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import type { UserId } from '@pleey/domain/identity';
import { MediaProcessingErrorCode } from '@pleey/domain/media';
import type { OrganizationId } from '@pleey/domain/organization';
import { ProcessingStatus } from '@pleey/domain/processing';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { MediaProcessingStore } from '../../application/processing/media-processing-store.js';
import { MediaProcessingSubmissionIdentifier } from '../../application/processing/media-processing-submission-identifier.js';
import type { MediaEncodingProfile } from '../../domain/processing/media-encoding-profile.js';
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
import { MediaPublications } from './media-publication.js';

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
    private readonly publications: MediaPublications,
  ) {
    super();
  }

  async assertAccess(
    target: MediaProcessingTarget,
    userId: UserId,
    expectedOrganization?: string,
  ): Promise<MediaEncodingProfile> {
    return this.database.transaction(
      async (transaction) => (await this.publications.lock(transaction, target, userId, expectedOrganization)).profile,
    );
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
          request.target.kind,
          request.target.resourceId,
          fileName,
          input.sha256,
          input.size,
          input.contentType,
        ]),
      )
      .digest('hex');
    return this.database.transaction(async (transaction) => {
      const scope = await this.publications.lock(transaction, request.target, request.userId);
      const [created] = await transaction
        .insert(mediaProcessingSubmissions)
        .values({
          id: request.id,
          userId: request.userId,
          organizationId: scope.organizationId,
          targetKind: request.target.kind,
          targetId: request.target.resourceId,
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
        this.policy.assertOrganization(existing.organizationId, scope.organizationId);
        return this.hydrate(transaction, existing);
      }
      await this.staging.retain(transaction, input);
      const superseded = await scope.reserve(request.id);
      if (superseded) await this.failWithinTransaction(transaction, superseded, MediaProcessingErrorCode.SUPERSEDED);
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
      const scope = await this.publications.lock(
        transaction,
        this.target(initial),
        initial.userId,
        initial.organizationId,
      );
      const [row] = await transaction
        .select()
        .from(mediaProcessingSubmissions)
        .where(eq(mediaProcessingSubmissions.id, id))
        .for('update');
      if (this.policy.isTerminal(row.status)) return null;
      scope.assertCurrent(id);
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
      const scope = await this.publications.lock(
        transaction,
        this.target(initial),
        initial.userId,
        initial.organizationId,
      );
      const [row] = await transaction
        .select()
        .from(mediaProcessingSubmissions)
        .where(eq(mediaProcessingSubmissions.id, id))
        .for('update');
      if (this.policy.isTerminal(row.status)) return this.hydrate(transaction, row);
      scope.assertCurrent(id);
      this.outputPolicy.assert(scope.profile, output);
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
      const released = await scope.publish(id, assetId, output);
      for (const previous of released) await this.lifecycle.retire(transaction, previous);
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

  private target(row: typeof mediaProcessingSubmissions.$inferSelect): MediaProcessingTarget {
    return { kind: row.targetKind, resourceId: row.targetId };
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
      profile: this.publications.profile(row.targetKind),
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
