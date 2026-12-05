import type { PendingMedia } from '../../domains/media/ports/media-submissions';
import type { MediaSubmissionFieldsFragment } from '../graphql/generated/graphql';
export const MediaSubmissionSenderToken = Symbol('MediaSubmissionSender');
export interface MediaSubmissionSender {
  readonly kind: string;
  submit(pending: PendingMedia, file: File, signal?: AbortSignal): Promise<MediaSubmissionFieldsFragment>;
}
