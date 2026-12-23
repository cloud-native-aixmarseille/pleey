import { Inject, Injectable } from '@nestjs/common';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import {
  FailMediaProcessingUseCase,
  MediaProcessingSubmissionIdentifier,
  ProcessMediaUseCase,
} from '@pleey/backend-media/application';
import {
  MEDIA_PROCESSING_FAILURE_QUEUE,
  MEDIA_PROCESSING_MAINTENANCE_QUEUE,
  MEDIA_PROCESSING_QUEUE,
  MediaDeliveryRecovery,
} from '@pleey/backend-media/infrastructure';
import { SubmissionConsumer } from '../jobs/submission-consumer.js';

export const MediaConcurrencyProvider = Symbol('MediaConcurrency');
@Injectable()
export class MediaConsumer extends SubmissionConsumer {
  constructor(
    @Inject(PgBoss) jobs: PgBoss,
    process: ProcessMediaUseCase,
    fail: FailMediaProcessingUseCase,
    identifiers: MediaProcessingSubmissionIdentifier,
    @Inject(MediaConcurrencyProvider) concurrency: number,
    recovery: MediaDeliveryRecovery,
  ) {
    super(jobs, {
      queue: MEDIA_PROCESSING_QUEUE,
      failureQueue: MEDIA_PROCESSING_FAILURE_QUEUE,
      maintenanceQueue: MEDIA_PROCESSING_MAINTENANCE_QUEUE,
      concurrency,
      process: (id, signal) => process.execute(identifiers.parse(id), signal),
      fail: (id) => fail.execute(identifiers.parse(id)),
      reconcile: (signal) => recovery.reconcile(signal),
    });
  }
}
