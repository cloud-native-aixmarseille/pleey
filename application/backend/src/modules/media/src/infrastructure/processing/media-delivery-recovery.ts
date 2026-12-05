import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { mediaProcessingSubmissions } from '@pleey/backend-database/schema';
import { SubmissionDeliveryRecovery, SubmissionDeliveryState } from '@pleey/backend-jobs/runtime';
import { ACTIVE_PROCESSING_STATUSES } from '@pleey/domain/processing';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { MediaProcessingSubmissionIdentifier } from '../../application/processing/media-processing-submission-identifier.js';
import { FailMediaProcessingUseCase } from '../../application/processing/use-cases/fail-media-processing-use-case.js';
import { MediaProcessingPolicy } from '../../domain/processing/media-processing-policy.js';
import { MEDIA_PROCESSING_QUEUE } from '../media-job-queues.js';

/** Repairs missing native delivery after long downtime; pg-boss retains retry ownership. */
@Injectable()
export class MediaDeliveryRecovery {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly delivery: SubmissionDeliveryRecovery,
    private readonly identifiers: MediaProcessingSubmissionIdentifier,
    private readonly policy: MediaProcessingPolicy,
    private readonly fail: FailMediaProcessingUseCase,
  ) {}

  async reconcile(signal: AbortSignal): Promise<void> {
    let after: string | undefined;
    for (;;) {
      signal.throwIfAborted();
      const candidates = await this.database
        .select({ id: mediaProcessingSubmissions.id })
        .from(mediaProcessingSubmissions)
        .where(
          and(
            inArray(mediaProcessingSubmissions.status, [...ACTIVE_PROCESSING_STATUSES]),
            after ? gt(mediaProcessingSubmissions.id, after) : undefined,
          ),
        )
        .orderBy(mediaProcessingSubmissions.id)
        .limit(50);
      if (!candidates.length) return;
      for (const { id } of candidates) {
        signal.throwIfAborted();
        const exhausted = await this.database.transaction(async (transaction) => {
          const [receipt] = await transaction
            .select({ status: mediaProcessingSubmissions.status })
            .from(mediaProcessingSubmissions)
            .where(eq(mediaProcessingSubmissions.id, id))
            .for('update');
          if (!receipt || this.policy.isTerminal(receipt.status)) return false;
          return (
            (await this.delivery.reconcile(MEDIA_PROCESSING_QUEUE, id, transaction)) ===
            SubmissionDeliveryState.EXHAUSTED
          );
        });
        if (exhausted) await this.fail.execute(this.identifiers.parse(id));
      }
      after = candidates.at(-1)?.id;
    }
  }
}
