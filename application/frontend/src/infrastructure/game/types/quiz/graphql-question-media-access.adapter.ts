import { inject, injectable } from 'inversify';
import { AuthError } from '../../../../domains/identity/errors/auth-error';
import { AuthErrorCode } from '../../../../domains/identity/errors/auth-error-code';
import type {
  MediaAccessGrant,
  MediaAccessPort,
  MediaAccessRequest,
} from '../../../../domains/media/ports/media-access.port';
import { GraphqlClient } from '../../../graphql/client/graphql-client';
import { QuizQuestionMediaAccessDocument } from '../../../graphql/generated/graphql';

@injectable()
export class GraphqlQuestionMediaAccessAdapter implements MediaAccessPort {
  constructor(@inject(GraphqlClient) private readonly graphql: GraphqlClient) {}

  async renew(request: MediaAccessRequest): Promise<MediaAccessGrant> {
    if (request.partyId !== undefined) {
      throw new AuthError(AuthErrorCode.UNAUTHORIZED, { operation: 'renewPartyMediaWithoutConnection' });
    }
    const response = await this.graphql.request(QuizQuestionMediaAccessDocument, { assetId: request.id });
    return response.quizQuestionMediaAccess;
  }
}
