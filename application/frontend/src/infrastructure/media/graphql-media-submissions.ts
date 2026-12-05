import { MediaProcessingErrorCode, MediaProcessingPurpose } from '@pleey/domain/media';
import { inject, injectable } from 'inversify';
import { v7 as uuidv7 } from 'uuid';
import type { MediaSubmission, MediaSubmissions, PendingMedia } from '../../domains/media/ports/media-submissions';
import { isDomainError } from '../../domains/shared/errors/domain-error';
import { GraphqlClient } from '../graphql/client/graphql-client';
import {
  MediaProcessingPurpose as GraphqlMediaPurpose,
  MediaProcessingSubmissionDocument,
  type MediaSubmissionFieldsFragment,
  SubmitQuestionMediaDocument,
  SubmitThemeAssetDocument,
} from '../graphql/generated/graphql';
import { processingStatuses } from '../graphql/processing-statuses';

const purposes: Record<GraphqlMediaPurpose, MediaProcessingPurpose> = {
  [GraphqlMediaPurpose.Question]: MediaProcessingPurpose.QUESTION,
  [GraphqlMediaPurpose.ThemeAsset]: MediaProcessingPurpose.THEME_ASSET,
};
@injectable()
export class GraphqlMediaSubmissions implements MediaSubmissions {
  constructor(@inject(GraphqlClient) private readonly client: GraphqlClient) {}
  createIdentifier() {
    return uuidv7();
  }
  async submit(pending: PendingMedia, file: File, signal?: AbortSignal): Promise<MediaSubmission> {
    const input = { submissionId: pending.id, file };
    const options = {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(300000)]) : AbortSignal.timeout(300000),
    };
    if (pending.target.purpose === MediaProcessingPurpose.QUESTION) {
      const result = await this.client.request(
        SubmitQuestionMediaDocument,
        { input: { ...input, questionId: pending.target.questionId } },
        options,
      );
      return this.map(result.submitQuestionMedia);
    }
    const result = await this.client.request(
      SubmitThemeAssetDocument,
      { input: { ...input, organizationId: pending.target.organizationId } },
      options,
    );
    return this.map(result.submitThemeAsset);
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
    return { ...value, purpose: purposes[value.purpose], status: processingStatuses[value.status] };
  }
}
