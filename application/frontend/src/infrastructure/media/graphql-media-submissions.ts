import { MediaProcessingErrorCode } from '@pleey/domain/media';
import { inject, injectable, multiInject } from 'inversify';
import { v7 as uuidv7 } from 'uuid';
import type { MediaSubmission, MediaSubmissions, PendingMedia } from '../../domains/media/ports/media-submissions';
import { createDomainError, isDomainError } from '../../domains/shared/errors/domain-error';
import { GraphqlClient } from '../graphql/client/graphql-client';
import { MediaProcessingSubmissionDocument, type MediaSubmissionFieldsFragment } from '../graphql/generated/graphql';
import { processingStatuses } from '../graphql/processing-statuses';
import { type MediaSubmissionSender, MediaSubmissionSenderToken } from './media-submission-sender';

@injectable()
export class GraphqlMediaSubmissions implements MediaSubmissions {
  constructor(
    @inject(GraphqlClient) private readonly client: GraphqlClient,
    @multiInject(MediaSubmissionSenderToken) private readonly senders: readonly MediaSubmissionSender[],
  ) {}
  createIdentifier() {
    return uuidv7();
  }
  async submit(pending: PendingMedia, file: File, signal?: AbortSignal): Promise<MediaSubmission> {
    const sender = this.senders.find((candidate) => candidate.kind === pending.target.kind);
    if (!sender)
      throw createDomainError(
        {
          code: MediaProcessingErrorCode.INVALID_INPUT,
          message: 'Unsupported media publication',
          messageKey: 'shared.processing.invalid',
        },
        { targetKind: pending.target.kind },
      );
    const deadline = AbortSignal.timeout(300000);
    return this.map(await sender.submit(pending, file, signal ? AbortSignal.any([signal, deadline]) : deadline));
  }

  async find(id: string, signal?: AbortSignal): Promise<MediaSubmission | null> {
    try {
      return this.map(
        (await this.client.request(MediaProcessingSubmissionDocument, { submissionId: id }, { signal }))
          .mediaProcessingSubmission,
      );
    } catch (error) {
      if (isDomainError(error) && error.code === MediaProcessingErrorCode.NOT_FOUND) return null;
      throw error;
    }
  }
  private map(value: MediaSubmissionFieldsFragment): MediaSubmission {
    return {
      ...value,
      target: { kind: value.targetKind, resourceId: value.targetId },
      status: processingStatuses[value.status],
    };
  }
}
