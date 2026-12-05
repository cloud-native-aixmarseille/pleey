import { QuestionMediaTarget } from '@pleey/domain/game';
import { inject, injectable } from 'inversify';
import type { PendingMedia } from '../../../../domains/media/ports/media-submissions';
import { GraphqlClient } from '../../../graphql/client/graphql-client';
import { SubmitQuestionMediaDocument } from '../../../graphql/generated/graphql';
import type { MediaSubmissionSender } from '../../../media/media-submission-sender';
@injectable()
export class GraphqlQuestionMediaSubmission implements MediaSubmissionSender {
  readonly kind = QuestionMediaTarget.QUESTION;
  constructor(@inject(GraphqlClient) private readonly client: GraphqlClient) {}
  async submit(pending: PendingMedia, file: File, signal?: AbortSignal) {
    const result = await this.client.request(
      SubmitQuestionMediaDocument,
      { input: { submissionId: pending.id, file, questionId: pending.target.resourceId } },
      { signal },
    );
    return result.submitQuestionMedia;
  }
}
