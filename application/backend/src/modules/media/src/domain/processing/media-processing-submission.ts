import type { FileReference } from '@pleey/backend-file-storage/contracts';
import type { UserId } from '@pleey/domain/identity';
import type { OrganizationId } from '@pleey/domain/organization';
import type { ProcessingStatus } from '@pleey/domain/processing';
import type { MediaEncodingProfile } from './media-encoding-profile.js';

export type MediaProcessingSubmissionId = string & { readonly __identifierBrand: 'MediaProcessingSubmissionId' };
/** Opaque routing key and resource identity; only its registered owner interprets it. */
export interface MediaProcessingTarget {
  readonly kind: string;
  readonly resourceId: string;
}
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
  readonly profile: MediaEncodingProfile;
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
