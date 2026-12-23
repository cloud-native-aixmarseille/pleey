import 'reflect-metadata';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { AuthErrorCode } from '../../../domains/identity/errors/auth-error-code';
import { GraphqlResponseFixtureFactory } from '../../../test-utils/fixtures/graphql-response-fixture-factory';
import { NativeAuthenticationClient } from '../../identity/native-authentication-client';
import { GraphqlClient } from './graphql-client';

const query = 'query Probe { title }';
const responses = new GraphqlResponseFixtureFactory();

function arrange() {
  const authentication = new NativeAuthenticationClient();
  const session = vi.spyOn(authentication, 'sessionKey', 'get').mockReturnValue('session-A');
  const check = vi.spyOn(authentication, 'check').mockResolvedValue(null);
  return { client: new GraphqlClient(authentication), session, check };
}

describe('GraphqlClient', () => {
  it('coalesces concurrent queries, sends cookies without bearer credentials, and fetches fresh data afterward', async () => {
    // Arrange
    onTestFinished(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(responses.success({ title: 'first' }))
      .mockResolvedValueOnce(responses.success({ title: 'second' }));
    vi.stubGlobal('fetch', fetch);
    const { client } = arrange();
    // Act
    const concurrent = await Promise.all([client.request(query), client.request(query)]);
    const later = await client.request(query);
    // Assert
    expect(concurrent).toEqual([{ title: 'first' }, { title: 'first' }]);
    expect(later).toEqual({ title: 'second' });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1].credentials).toBe('include');
    expect(new Headers(fetch.mock.calls[0][1].headers).has('authorization')).toBe(false);
  });

  it('releases failed shared queries for an explicit retry', async () => {
    // Arrange
    onTestFinished(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(responses.failure('INTERNAL_SERVER_ERROR'))
      .mockResolvedValueOnce(responses.success({ title: 'recovered' }));
    vi.stubGlobal('fetch', fetch);
    const { client } = arrange();
    // Act
    const failures = await Promise.allSettled([client.request(query), client.request(query)]);
    const retry = await client.request(query);
    // Assert
    expect(failures.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    expect(retry).toEqual({ title: 'recovered' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['success', 'failure'] as const)(
    'rejects a stale private %s without coalescing a replacement identity request',
    async (outcome) => {
      // Arrange
      onTestFinished(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
      });
      const pending = responses.pending();
      const fetch = vi
        .fn()
        .mockImplementationOnce(pending.fetch)
        .mockResolvedValueOnce(responses.success({ title: 'B' }));
      vi.stubGlobal('fetch', fetch);
      const { client, session } = arrange();
      const first = client.request(query);
      const rejection = expect(first).rejects.toMatchObject({ code: AuthErrorCode.SESSION_CHANGED });
      await pending.started;
      // Act
      session.mockReturnValue('session-B');
      const replacement = await client.request(query);
      pending.respond(
        outcome === 'success' ? responses.success({ title: 'private-A' }) : responses.failure('private-A-error'),
      );
      // Assert
      await rejection;
      expect(replacement).toEqual({ title: 'B' });
      expect(fetch).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ['UNAUTHENTICATED', 1],
    ['FORBIDDEN', 0],
  ] as const)('does not replay a failed mutation after %s', async (code, checks) => {
    // Arrange
    onTestFinished(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fetch = vi.fn().mockResolvedValue(responses.failure(code));
    vi.stubGlobal('fetch', fetch);
    const { client, check } = arrange();
    // Act + Assert
    await expect(client.request('mutation Update { updateTitle }')).rejects.toMatchObject({ code });
    expect(check).toHaveBeenCalledTimes(checks);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
