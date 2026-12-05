import { Inject, Injectable } from '@nestjs/common';
import { FailImportUseCase, ImportSubmissionIdentifier, ProcessImportUseCase } from '@pleey/backend-games/application';
import {
  IMPORT_FAILURE_QUEUE,
  IMPORT_MAINTENANCE_QUEUE,
  IMPORT_QUEUE,
  ImportDeliveryRecovery,
} from '@pleey/backend-games/infrastructure';
import { PgBoss } from '@pleey/backend-jobs/runtime';
import { SubmissionConsumer } from '../jobs/submission-consumer.js';

export const ImportConcurrencyProvider = Symbol('ImportConcurrency');
@Injectable()
export class ImportConsumer extends SubmissionConsumer {
  constructor(
    @Inject(PgBoss) jobs: PgBoss,
    process: ProcessImportUseCase,
    fail: FailImportUseCase,
    identifiers: ImportSubmissionIdentifier,
    @Inject(ImportConcurrencyProvider) concurrency: number,
    recovery: ImportDeliveryRecovery,
  ) {
    super(jobs, {
      queue: IMPORT_QUEUE,
      failureQueue: IMPORT_FAILURE_QUEUE,
      maintenanceQueue: IMPORT_MAINTENANCE_QUEUE,
      concurrency,
      process: (id, signal) => process.execute(identifiers.parse(id), signal),
      fail: (id) => fail.execute(identifiers.parse(id)),
      reconcile: (signal) => recovery.reconcile(signal),
    });
  }
}
