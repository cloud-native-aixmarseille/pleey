import { type DynamicModule, Module } from '@nestjs/common';
import {
  FailImportUseCase,
  IMPORT_PROCESSING_LIMITS,
  ImportInputStore,
  type ImportProcessingLimits,
  PredictionImportPromptMapper,
  ProcessImportUseCase,
  playableContentImportProviders,
  QuizImportQuestionMapper,
} from '@pleey/backend-games/application';
import { SelectableOptionPolicy } from '@pleey/backend-games/domain';
import {
  ImportDeliveryRecovery,
  ImportPersistenceModule,
  StoredImportInputs,
} from '@pleey/backend-games/infrastructure';
import { SubmissionDeliveryRecovery } from '@pleey/backend-jobs/runtime';
import { ImportConcurrencyProvider, ImportConsumer } from '../infrastructure/imports/import-consumer.js';

export interface ImportWorkerConfiguration extends ImportProcessingLimits {
  readonly concurrency: number;
}

@Module({})
export class ImportProcessingModule {
  static register(configuration: ImportWorkerConfiguration): DynamicModule {
    return {
      module: ImportProcessingModule,
      imports: [ImportPersistenceModule],
      providers: [
        { provide: IMPORT_PROCESSING_LIMITS, useValue: configuration },
        { provide: ImportConcurrencyProvider, useValue: configuration.concurrency },
        StoredImportInputs,
        { provide: ImportInputStore, useExisting: StoredImportInputs },
        ...playableContentImportProviders,
        QuizImportQuestionMapper,
        PredictionImportPromptMapper,
        SelectableOptionPolicy,
        ProcessImportUseCase,
        FailImportUseCase,
        SubmissionDeliveryRecovery,
        ImportDeliveryRecovery,
        ImportConsumer,
      ],
    };
  }
}
