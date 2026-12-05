import { ThemeMediaTarget } from '@pleey/domain/theme';
import { inject, injectable } from 'inversify';
import type { PendingMedia } from '../../domains/media/ports/media-submissions';
import { GraphqlClient } from '../graphql/client/graphql-client';
import { SubmitThemeAssetDocument } from '../graphql/generated/graphql';
import type { MediaSubmissionSender } from '../media/media-submission-sender';
@injectable()
export class GraphqlThemeMediaSubmission implements MediaSubmissionSender {
  readonly kind = ThemeMediaTarget.ASSET;
  constructor(@inject(GraphqlClient) private readonly client: GraphqlClient) {}
  async submit(pending: PendingMedia, file: File, signal?: AbortSignal) {
    const result = await this.client.request(
      SubmitThemeAssetDocument,
      { input: { submissionId: pending.id, file, organizationId: pending.target.resourceId } },
      { signal },
    );
    return result.submitThemeAsset;
  }
}
