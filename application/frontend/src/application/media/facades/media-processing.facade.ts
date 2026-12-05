import { MediaProcessingPurpose } from '@pleey/domain/media';
import { inject, injectable } from 'inversify';
import { MediaUploadPolicy } from '../../../domains/media/media-upload-policy';
import {
  type MediaSubmissions,
  MediaSubmissionsToken,
  type MediaSubmissionTarget,
  type PendingMedia,
} from '../../../domains/media/ports/media-submissions';
import { type StoragePort, StoragePortToken } from '../../../domains/shared/ports/storage.port';
import { MediaSubmissionIdentifier } from '../media-submission-identifier';

/** Stores only reconciliation hints. Authorization and completion always come from the server. */
@injectable()
export class MediaProcessingFacade {
  constructor(
    @inject(StoragePortToken) private readonly storage: StoragePort,
    @inject(MediaSubmissionsToken) private readonly submissions: MediaSubmissions,
    @inject(MediaSubmissionIdentifier) private readonly identifiers: MediaSubmissionIdentifier,
    @inject(MediaUploadPolicy) private readonly uploads: MediaUploadPolicy,
  ) {}
  pending(userId: string, context: string, target: MediaSubmissionTarget): PendingMedia | null {
    const raw = this.storage.getItem(this.key(userId, context));
    if (!raw) return null;
    try {
      const value = JSON.parse(raw);
      if (
        !this.identifiers.parseOrNull(value.id) ||
        typeof value.fileName !== 'string' ||
        value.fileName.length > 255 ||
        !value.target ||
        !this.sameTarget(value.target, target)
      )
        return null;
      return value;
    } catch {
      return null;
    }
  }
  begin(userId: string, context: string, target: MediaSubmissionTarget, fileName: string): PendingMedia {
    const pending = this.pending(userId, context, target) ?? {
      id: this.submissions.createIdentifier(),
      target,
      fileName,
    };
    this.storage.setItem(this.key(userId, context), JSON.stringify(pending));
    return pending;
  }
  accepts(purpose: MediaProcessingPurpose, file: File) {
    return this.uploads.accepts(purpose, file);
  }
  submit(pending: PendingMedia, file: File, signal?: AbortSignal) {
    return this.submissions.submit(pending, file, signal);
  }
  inspect(id: string, signal?: AbortSignal) {
    return this.submissions.find(id, signal);
  }
  forget(userId: string, context: string, target: MediaSubmissionTarget, id: string) {
    if (this.pending(userId, context, target)?.id === id) this.storage.removeItem(this.key(userId, context));
  }
  sameTarget(left: MediaSubmissionTarget, right: MediaSubmissionTarget): boolean {
    if (left.purpose !== right.purpose) return false;
    return left.purpose === MediaProcessingPurpose.QUESTION
      ? right.purpose === MediaProcessingPurpose.QUESTION && left.questionId === right.questionId
      : right.purpose === MediaProcessingPurpose.THEME_ASSET && left.organizationId === right.organizationId;
  }
  private key(userId: string, context: string) {
    return `pleey:media:v1:${userId}:${context}`;
  }
}
