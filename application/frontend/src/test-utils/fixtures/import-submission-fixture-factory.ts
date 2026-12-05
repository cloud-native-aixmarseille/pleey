import { GameType } from '@pleey/domain/game';
import { ProcessingStatus } from '@pleey/domain/processing';
import { vi } from 'vitest';
import { ImportRecoveryService } from '../../application/game/imports/import-recovery.service';
import { ImportSubmissionIdentifier } from '../../application/game/imports/import-submission-identifier';
import type { ImportSubmission, ImportSubmissions, PendingImport } from '../../domains/game/imports/import-submission';
import { ProjectIdentifierMockFactory } from '../mocks/project-identifier-mock-factory';
import { StoragePortMockFactory } from '../mocks/storage-port-mock-factory';
import { coerceUuidV7TestValue } from './uuid-v7-test-value';

export class ImportSubmissionFixtureFactory {
  create() {
    const pending: PendingImport = {
      id: coerceUuidV7TestValue(71),
      projectId: new ProjectIdentifierMockFactory().create().parse(1),
      gameType: GameType.Quiz,
      title: 'Imported game',
      description: null,
      fileName: 'questions.txt',
    };
    const receipt: ImportSubmission = {
      ...pending,
      status: ProcessingStatus.QUEUED,
      resultDefinitionId: null,
      failureCode: null,
      failureItemIndex: null,
    };
    const submissions = {
      createIdentifier: vi.fn<ImportSubmissions['createIdentifier']>().mockReturnValue(pending.id),
      submit: vi.fn<ImportSubmissions['submit']>().mockResolvedValue(receipt),
      find: vi.fn<ImportSubmissions['find']>().mockResolvedValue(receipt),
    };
    const storage = new StoragePortMockFactory().create();
    return {
      pending,
      receipt,
      submissions,
      storage,
      recovery: new ImportRecoveryService(storage, submissions, new ImportSubmissionIdentifier()),
    };
  }
}
