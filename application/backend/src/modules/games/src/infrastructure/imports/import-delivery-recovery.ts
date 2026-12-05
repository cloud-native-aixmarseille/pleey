import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { importSubmissions } from '@pleey/backend-database/schema';
import { SubmissionDeliveryRecovery, SubmissionDeliveryState } from '@pleey/backend-jobs/runtime';
import { ACTIVE_PROCESSING_STATUSES } from '@pleey/domain/processing';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { ImportSubmissionIdentifier } from '../../application/imports/import-submission-identifier.js';
import { FailImportUseCase } from '../../application/imports/use-cases/fail-import-use-case.js';
import { ImportSubmissionPolicy } from '../../domain/imports/services/import-submission-policy.js';
import { IMPORT_QUEUE } from './import-queue.js';

/** Repairs missing native delivery after long downtime; pg-boss retains retry ownership. */
@Injectable()
export class ImportDeliveryRecovery {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly delivery: SubmissionDeliveryRecovery,
    private readonly identifiers: ImportSubmissionIdentifier,
    private readonly policy: ImportSubmissionPolicy,
    private readonly fail: FailImportUseCase,
  ) {}

  async reconcile(signal: AbortSignal): Promise<void> {
    let after: string | undefined;
    for (;;) {
      signal.throwIfAborted();
      const candidates = await this.database
        .select({ id: importSubmissions.id })
        .from(importSubmissions)
        .where(
          and(
            inArray(importSubmissions.status, [...ACTIVE_PROCESSING_STATUSES]),
            after ? gt(importSubmissions.id, after) : undefined,
          ),
        )
        .orderBy(importSubmissions.id)
        .limit(50);
      if (!candidates.length) return;
      for (const { id } of candidates) {
        signal.throwIfAborted();
        const exhausted = await this.database.transaction(async (transaction) => {
          const [receipt] = await transaction
            .select({ status: importSubmissions.status })
            .from(importSubmissions)
            .where(eq(importSubmissions.id, id))
            .for('update');
          if (!receipt || this.policy.isTerminal(receipt.status)) return false;
          return (await this.delivery.reconcile(IMPORT_QUEUE, id, transaction)) === SubmissionDeliveryState.EXHAUSTED;
        });
        if (exhausted) await this.fail.execute(this.identifiers.parse(id));
      }
      after = candidates.at(-1)?.id;
    }
  }
}
