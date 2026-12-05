import { MediaProcessingPurpose } from '@pleey/domain/media';
import { ProcessingStatus } from '@pleey/domain/processing';
import { vi } from 'vitest';
import { MediaProcessingFacade } from '../../application/media/facades/media-processing.facade';
import { MediaSubmissionIdentifier } from '../../application/media/media-submission-identifier';
import { MediaUploadPolicy } from '../../domains/media/media-upload-policy';
import type { MediaSubmission, MediaSubmissions, PendingMedia } from '../../domains/media/ports/media-submissions';
import { StoragePortMockFactory } from '../mocks/storage-port-mock-factory';
import { coerceUuidV7TestValue } from './uuid-v7-test-value';
export class MediaSubmissionFixtureFactory {
  completed(pending: PendingMedia): MediaSubmission {
    return {
      id: pending.id,
      purpose: pending.target.purpose,
      questionId: pending.target.purpose === MediaProcessingPurpose.QUESTION ? pending.target.questionId : null,
      organizationId:
        pending.target.purpose === MediaProcessingPurpose.THEME_ASSET
          ? pending.target.organizationId
          : coerceUuidV7TestValue(1),
      fileName: pending.fileName,
      status: ProcessingStatus.SUCCEEDED,
      resultAssetId: coerceUuidV7TestValue(73),
      failureCode: null,
    };
  }
  create() {
    const pending: PendingMedia = {
      id: coerceUuidV7TestValue(72),
      target: { purpose: MediaProcessingPurpose.QUESTION, questionId: coerceUuidV7TestValue(21) },
      fileName: 'clue.png',
    };
    const receipt: MediaSubmission = {
      id: pending.id,
      purpose: pending.target.purpose,
      questionId: coerceUuidV7TestValue(21),
      organizationId: coerceUuidV7TestValue(1),
      fileName: pending.fileName,
      status: ProcessingStatus.QUEUED,
      resultAssetId: null,
      failureCode: null,
    };
    const submissions = {
      createIdentifier: vi.fn<MediaSubmissions['createIdentifier']>().mockReturnValue(pending.id),
      submit: vi.fn<MediaSubmissions['submit']>().mockResolvedValue(receipt),
      find: vi.fn<MediaSubmissions['find']>().mockResolvedValue(receipt),
    };
    const storage = new StoragePortMockFactory().create();
    return {
      pending,
      receipt,
      submissions,
      storage,
      recovery: new MediaProcessingFacade(
        storage,
        submissions,
        new MediaSubmissionIdentifier(),
        new MediaUploadPolicy(),
      ),
    };
  }
}
