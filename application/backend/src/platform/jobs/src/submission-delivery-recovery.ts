import { Inject, Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { states as JobState, PgBoss } from 'pg-boss';
import { jobTransaction } from './job-transaction.js';

export enum SubmissionDeliveryState {
  AVAILABLE = 'available',
  EXHAUSTED = 'exhausted',
}
@Injectable()
export class SubmissionDeliveryRecovery {
  constructor(@Inject(PgBoss) private readonly jobs: PgBoss) {}
  async reconcile(queue: string, id: string, transaction: DatabaseTransaction): Promise<SubmissionDeliveryState> {
    const db = jobTransaction(transaction);
    const [job] = await this.jobs.findJobs(queue, { id, db });
    if (job)
      return [JobState.failed, JobState.cancelled, JobState.completed].some((state) => state === job.state)
        ? SubmissionDeliveryState.EXHAUSTED
        : SubmissionDeliveryState.AVAILABLE;
    const created = await this.jobs.send(queue, { version: 1, submissionId: id }, { id, db });
    if (!created) throw new Error('SUBMISSION_DELIVERY_RECOVERY_FAILED');
    return SubmissionDeliveryState.AVAILABLE;
  }
}
