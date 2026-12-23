import { describe, expect, it } from 'vitest';
import { AuthErrorCode } from '../../../../domains/identity/errors/auth-error-code';
import { createMediaAccessFixture } from '../../../../test-utils/fixtures/media-access.fixture';
import { GraphqlClientMockFactory } from '../../../../test-utils/mocks/graphql-client-mock-factory';
import { GraphqlQuestionMediaAccessAdapter } from './graphql-question-media-access.adapter';

describe('GraphqlQuestionMediaAccessAdapter', () => {
  it('renews authoring media through authenticated GraphQL', async () => {
    // Arrange
    const fixture = createMediaAccessFixture();
    const graphql = new GraphqlClientMockFactory().create({
      requestResult: { quizQuestionMediaAccess: fixture.renewed },
    });
    // Act
    const grant = await new GraphqlQuestionMediaAccessAdapter(graphql.client).renew({ id: fixture.initial.id });
    // Assert
    expect(grant).toEqual(fixture.renewed);
  });

  it('cannot use authoring access as fallback for a party grant', async () => {
    // Arrange
    const graphql = new GraphqlClientMockFactory().create();
    const adapter = new GraphqlQuestionMediaAccessAdapter(graphql.client);
    // Act + Assert
    await expect(adapter.renew({ id: 'asset-1', partyId: 'party-1' })).rejects.toMatchObject({
      code: AuthErrorCode.UNAUTHORIZED,
    });
    expect(graphql.requestMock).not.toHaveBeenCalled();
  });
});
