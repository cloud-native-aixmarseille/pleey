import type { FileReference } from '@pleey/backend-file-storage/contracts';
import type { UserId } from '@pleey/domain/identity';
import type { MediaProcessingPurpose } from '@pleey/domain/media';
import type { OrganizationId } from '@pleey/domain/organization';
import type { ProcessingStatus } from '@pleey/domain/processing';

export type MediaProcessingSubmissionId = string & { readonly __identifierBrand: 'MediaProcessingSubmissionId' };
export type MediaProcessingTarget =
  | { readonly purpose: MediaProcessingPurpose.QUESTION; readonly questionId: string }
  | { readonly purpose: MediaProcessingPurpose.THEME_ASSET; readonly organizationId: OrganizationId };
export interface MediaSubmissionRequest {
  readonly id: MediaProcessingSubmissionId;
  readonly userId: UserId;
  readonly target: MediaProcessingTarget;
}
export interface MediaProcessingInput {
  readonly reference: FileReference;
  readonly sha256: string;
  readonly size: number;
  readonly contentType: string;
}
export interface MediaProcessingSubmission extends MediaSubmissionRequest {
  readonly organizationId: OrganizationId;
  readonly fileName: string;
  readonly input: MediaProcessingInput;
  readonly status: ProcessingStatus;
  readonly resultAssetId: string | null;
  readonly failureCode: string | null;
  readonly createdAt: Date;
  readonly completedAt: Date | null;
}
export interface MediaProcessingOutput extends MediaProcessingInput {
  readonly width: number | null;
  readonly height: number | null;
  readonly durationSeconds: number | null;
}
