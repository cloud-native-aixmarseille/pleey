import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { AuthErrorCode } from '../../domains/identity/errors/auth-error-code';
import { AppAuthProviderFixtureFactory } from '../../test-utils/fixtures/app-auth-provider-fixture-factory';

const fixtures = new AppAuthProviderFixtureFactory();

describe('NativeAuthenticationClient', () => {
  it('coalesces overlapping session checks and reuses an existing identity without requiring Web Locks', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(fixtures.session());
    vi.stubGlobal('isSecureContext', false);
    const checks = await Promise.all([fixture.authentication.check(), fixture.authentication.check()]);
    const existing = await fixture.authentication.ensureGuest(new AbortController().signal);
    expect(checks[0]?.user.id).toBe(existing.user.id);
    expect(checks[1]?.user.id).toBe(existing.user.id);
    expect(fixture.fetch).toHaveBeenCalledTimes(2);
  });

  it('creates only one guest for simultaneous explicit play intents and confirms it inside the lock', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(null);
    const guest = fixtures.session(true);
    let tail: Promise<unknown> = Promise.resolve();
    const request = vi.fn((_name: string, _options: unknown, callback: () => Promise<unknown>) => {
      const operation = tail.then(callback);
      tail = operation.catch(() => {});
      return operation;
    });
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { locks: { request }, onLine: true });
    let created = false;
    fixture.fetch.mockImplementation((url) => {
      if (String(url).includes('/sign-in/anonymous')) {
        created = true;
        return Promise.resolve(Response.json({ user: guest.user }));
      }
      return Promise.resolve(Response.json(created ? guest : null));
    });
    const sessions = await Promise.all([
      fixture.authentication.ensureGuest(new AbortController().signal),
      fixture.authentication.ensureGuest(new AbortController().signal),
    ]);
    expect(sessions.map((session) => session.user.id)).toEqual([guest.user.id, guest.user.id]);
    expect(fixture.fetch.mock.calls.filter(([url]) => String(url).includes('/sign-in/anonymous'))).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('awaits the current native refresh when a session signal supersedes its own request', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(null);
    const { result, unmount } = renderHook(() => fixture.authentication.client.useSession());
    const current = fixtures.session(true);
    await waitFor(() => expect(result.current.isPending).toBe(false));
    let completeRefresh!: (response: Response) => void;
    const refreshed = new Promise<Response>((resolve) => {
      completeRefresh = resolve;
    });
    fixture.fetch.mockClear();
    fixture.fetch
      .mockImplementationOnce(
        (_url, options: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
              once: true,
            });
          }),
      )
      .mockReturnValueOnce(refreshed);
    try {
      const checking = fixture.authentication.check().then(
        (value) => ({ value }),
        (error) => ({ error }),
      );
      await waitFor(() => expect(fixture.fetch).toHaveBeenCalledOnce());
      act(() => fixture.authentication.client.$store.notify('$sessionSignal'));
      await waitFor(() => expect(fixture.fetch).toHaveBeenCalledTimes(2));
      await act(async () => {
        completeRefresh(Response.json(current));
      });
      expect(await checking).toMatchObject({ value: { session: { id: current.session.id } } });
      expect(result.current.data?.session.id).toBe(current.session.id);
    } finally {
      unmount();
    }
  });

  it('does not create an identity when native session validation is unavailable', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(null);
    fixture.fetch.mockResolvedValue(Response.json({ code: 'UNAVAILABLE' }, { status: 503 }));
    await expect(fixture.authentication.ensureGuest(new AbortController().signal)).rejects.toMatchObject({
      code: AuthErrorCode.SESSION_UNAVAILABLE,
    });
    expect(fixture.fetch.mock.calls.every(([url]) => String(url).includes('/get-session'))).toBe(true);
  });

  it('requires a supported secure browser before creating a new guest', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(null);
    vi.stubGlobal('isSecureContext', false);
    await expect(fixture.authentication.ensureGuest(new AbortController().signal)).rejects.toMatchObject({
      code: AuthErrorCode.WEB_LOCKS_REQUIRED,
    });
    expect(fixture.fetch.mock.calls.every(([url]) => String(url).includes('/get-session'))).toBe(true);
  });
});
