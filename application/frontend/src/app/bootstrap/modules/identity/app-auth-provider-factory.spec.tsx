import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { IdentityAccessResultKind } from '../../../../domains/identity/entities/identity-linking';
import { IdentitySessionStatus } from '../../../../domains/identity/entities/identity-session-status';
import { AuthErrorCode } from '../../../../domains/identity/errors/auth-error-code';
import { StorageKey } from '../../../../domains/shared/value-objects/storage-key';
import { useAuth } from '../../../../presentation/identity/contexts/auth-context';
import { GuestOnlyRoute } from '../../../../presentation/shared/routing/guest-only-route';
import { ProtectedRoute } from '../../../../presentation/shared/routing/protected-route';
import { AppAuthProviderFixtureFactory } from '../../../../test-utils/fixtures/app-auth-provider-fixture-factory';

const fixtures = new AppAuthProviderFixtureFactory();

describe('AppAuthProviderFactory', () => {
  it('keeps guest participation separate from registered-account UI and never creates a guest during startup', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      sessionStorage.clear();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(fixtures.session(true));
    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) => <StrictMode>{fixture.factory.wrap(children)}</StrictMode>,
    });
    await waitFor(() => expect(result.current.sessionStatus).toBe(IdentitySessionStatus.AVAILABLE));
    expect(result.current.user).toBeNull();
    expect(result.current.identity?.anonymous).toBe(true);
    expect(fixture.fetch.mock.calls.every(([url]) => String(url).includes('/get-session'))).toBe(true);
  });

  it('preserves mounted drafts for the same identity and clears them after a confirmed identity change', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      sessionStorage.clear();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create();
    render(
      fixture.factory.wrap(
        <ProtectedRoute>
          <input aria-label="Draft" />
        </ProtectedRoute>,
      ),
    );
    const draft = await screen.findByRole('textbox');
    fireEvent.change(draft, { target: { value: 'Unsaved edit' } });
    fixture.storage.setItem(StorageKey.THEME_DRAFTS, 'private-drafts');
    act(() => fixture.publish(fixtures.session(), true));
    expect(screen.getByRole('textbox')).toBe(draft);
    expect(draft).toHaveValue('Unsaved edit');
    expect(fixture.storage.getItem(StorageKey.THEME_DRAFTS)).toBe('private-drafts');
    act(() => fixture.publish(fixtures.session(false, 2)));
    expect(screen.getByRole('textbox')).not.toBe(draft);
    expect(fixture.storage.getItem(StorageKey.THEME_DRAFTS)).toBeNull();
  });

  it('keeps unavailable startup distinct from confirmed absent identity', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      sessionStorage.clear();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(null);
    fixture.fetch.mockResolvedValue(Response.json({ code: 'UNAVAILABLE' }, { status: 503 }));
    const { result } = renderHook(() => useAuth(), { wrapper: ({ children }) => fixture.factory.wrap(children) });
    await waitFor(() => expect(result.current.sessionStatus).toBe(IdentitySessionStatus.UNAVAILABLE));
    expect(result.current.hasRestoredSession).toBe(false);
    expect(result.current.user).toBeNull();
    expect(result.current.identity).toBeNull();
  });

  it('preserves a sign-in draft while the native client rechecks an absent session', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      sessionStorage.clear();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(null);
    render(
      fixture.factory.wrap(
        <GuestOnlyRoute>
          <input aria-label="Email" />
        </GuestOnlyRoute>,
      ),
    );
    const draft = await screen.findByRole('textbox');
    fireEvent.change(draft, { target: { value: 'account@example.test' } });
    let settle!: (response: Response) => void;
    fixture.fetch.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          settle = resolve;
        }),
    );
    let checking!: Promise<unknown>;
    act(() => {
      checking = fixture.authentication.check();
    });
    await waitFor(() => expect(settle).toBeTypeOf('function'));
    expect(screen.getByRole('textbox')).toBe(draft);
    expect(draft).toHaveValue('account@example.test');
    await act(async () => {
      settle(Response.json(null));
      await checking;
    });
    expect(screen.getByRole('textbox')).toBe(draft);
  });

  it('requires guest consent, reuses an uncertain linking intent and prevents signing it out', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      sessionStorage.clear();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(fixtures.session(true));
    const login = vi.spyOn(fixture.repository, 'login').mockRejectedValue(new Error('Lost reply'));
    const { result } = renderHook(() => useAuth(), { wrapper: ({ children }) => fixture.factory.wrap(children) });
    await waitFor(() => expect(result.current.sessionStatus).toBe(IdentitySessionStatus.AVAILABLE));
    const credentials = { email: 'account@example.test', password: 'protected-password' };
    await act(async () => {
      await expect(result.current.signIn(credentials)).rejects.toMatchObject({
        code: AuthErrorCode.LINK_CHOICE_REQUIRED,
      });
    });
    expect(login).not.toHaveBeenCalled();
    await act(async () => {
      await expect(result.current.signIn({ ...credentials, linkGuest: true })).rejects.toThrow('Lost reply');
    });
    const intent = login.mock.calls[0][2];
    await act(async () => {
      await expect(result.current.signIn(credentials)).rejects.toThrow('Lost reply');
    });
    expect(login.mock.calls[1][2]).toBe(intent);
    expect(fixture.hint.read('session-1')).toBe(intent);
    expect(result.current.identity?.anonymous).toBe(true);
    await act(async () => {
      await expect(result.current.signOut()).rejects.toMatchObject({ code: AuthErrorCode.LINK_PENDING });
    });
    // Another native guest session cannot inherit this intent or act on it.
    act(() => fixture.publish(fixtures.session(true, 2)));
    expect(result.current.hasLinkIntent).toBe(false);
    await act(async () => {
      await expect(result.current.signIn(credentials)).rejects.toMatchObject({
        code: AuthErrorCode.LINK_CHOICE_REQUIRED,
      });
    });
    expect(login).toHaveBeenCalledTimes(2);
  });

  it('refuses overlapping identity actions until the current outcome settles', async () => {
    // Arrange + Act + Assert
    onTestFinished(() => {
      sessionStorage.clear();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const fixture = fixtures.create(null);
    let settle!: () => void;
    vi.spyOn(fixture.repository, 'login').mockImplementation(
      () =>
        new Promise((resolve) => {
          settle = () => resolve({ kind: IdentityAccessResultKind.AUTHENTICATED });
        }),
    );
    const logout = vi.spyOn(fixture.repository, 'logout');
    const { result } = renderHook(() => useAuth(), { wrapper: ({ children }) => fixture.factory.wrap(children) });
    await waitFor(() => expect(result.current.sessionStatus).toBe(IdentitySessionStatus.ABSENT));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.signIn({ email: 'account@example.test', password: 'protected-password' });
    });
    await waitFor(() => expect(settle).toBeTypeOf('function'));
    await act(async () => {
      await expect(result.current.signOut()).rejects.toMatchObject({ code: AuthErrorCode.SESSION_UNAVAILABLE });
    });
    expect(logout).not.toHaveBeenCalled();
    await act(async () => {
      settle();
      await pending;
    });
  });
});
