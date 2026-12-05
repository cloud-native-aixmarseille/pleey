import type { MediaProcessingPurpose } from '@pleey/domain/media';
import type { ProcessingStatus } from '@pleey/domain/processing';
export type MediaSubmissionTarget =
  | { readonly purpose: MediaProcessingPurpose.QUESTION; readonly questionId: string }
  | { readonly purpose: MediaProcessingPurpose.THEME_ASSET; readonly organizationId: string };
export interface PendingMedia {
  readonly id: string;
  readonly target: MediaSubmissionTarget;
  readonly fileName: string;
}
export interface MediaSubmission {
  readonly id: string;
  readonly purpose: MediaProcessingPurpose;
  readonly organizationId: string;
  readonly questionId: string | null;
  readonly fileName: string;
  readonly status: ProcessingStatus;
  readonly resultAssetId: string | null;
  readonly failureCode: string | null;
}
export interface MediaSubmissions {
  createIdentifier(): string;
  submit(pending: PendingMedia, file: File, signal?: AbortSignal): Promise<MediaSubmission>;
  find(id: string, signal?: AbortSignal): Promise<MediaSubmission | null>;
}
export const MediaSubmissionsToken = Symbol('MediaSubmissions');
