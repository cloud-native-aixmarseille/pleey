import { anonymousClient, inferAdditionalFields } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { injectable } from 'inversify';
import { AuthError } from '../../domains/identity/errors/auth-error';
import { AuthErrorCode } from '../../domains/identity/errors/auth-error-code';
import { API_URL } from '../config/api';

@injectable()
export class NativeAuthenticationClient {
  readonly client = createAuthClient({
    baseURL: API_URL,
    basePath: '/api/auth',
    plugins: [
      anonymousClient(),
      inferAdditionalFields({ user: { avatarMediaId: { type: 'string', required: false, input: false } } }),
    ],
    fetchOptions: { credentials: 'include', retry: 0, timeout: 15_000 },
    sessionOptions: { refetchInterval: 0, refetchOnWindowFocus: true, refetchWhenOffline: false },
  });
  private checkInProgress?: Promise<NativeBrowserSession | null>;

  /** Read the native store; Pleey keeps no credential or duplicate session cache. */
  get sessionKey(): string | null {
    return this.client.$store.atoms.session.get().data?.session.id ?? null;
  }

  check(): Promise<NativeBrowserSession | null> {
    if (this.checkInProgress) return this.checkInProgress;
    const operation = (async () => {
      await this.client.$store.atoms.session.get().refetch();
      // Native signals can supersede this request. Wait for that native query,
      // rather than treating its cancellation as a failed identity check.
      return this.readSettledSession();
    })();
    this.checkInProgress = operation;
    void operation
      .finally(() => {
        if (this.checkInProgress === operation) this.checkInProgress = undefined;
      })
      .catch(() => {});
    return operation;
  }

  private readSettledSession(): Promise<NativeBrowserSession | null> {
    const session = this.client.$store.atoms.session;
    return new Promise((resolve, reject) => {
      const unavailable = () => new AuthError(AuthErrorCode.SESSION_UNAVAILABLE, { operation: 'check' });
      const settle = () => {
        const current = session.get();
        if (current.isPending || current.isRefetching) return;
        unsubscribe();
        clearTimeout(timeout);
        if (current.error) reject(unavailable());
        else resolve(current.data);
      };
      const unsubscribe = session.listen(settle);
      const timeout = setTimeout(() => {
        unsubscribe();
        reject(unavailable());
      }, 15_000);
      settle();
    });
  }

  async ensureGuest(signal: AbortSignal): Promise<NativeBrowserSession> {
    signal.throwIfAborted();
    const current = await this.check();
    signal.throwIfAborted();
    if (current) return current;
    if (!window.isSecureContext || !navigator.locks)
      throw new AuthError(AuthErrorCode.WEB_LOCKS_REQUIRED, { operation: 'guestBootstrap' });
    return navigator.locks.request('pleey-guest-bootstrap', { signal }, async () => {
      signal.throwIfAborted();
      const existing = await this.check();
      signal.throwIfAborted();
      if (existing) return existing;
      const result = await this.client.signIn.anonymous({ fetchOptions: { signal } });
      if (result.error) throw nativeAuthenticationError(result.error, 'guestBootstrap');
      // An uncertain response never authorizes a second identity creation.
      const confirmed = await this.check();
      signal.throwIfAborted();
      if (!confirmed) throw new AuthError(AuthErrorCode.SESSION_UNAVAILABLE, { operation: 'confirmGuest' });
      return confirmed;
    });
  }
}

export type NativeBrowserSession = NativeAuthenticationClient['client']['$Infer']['Session'];

export function nativeAuthenticationError(
  error: { readonly code?: string; readonly status?: number },
  operation: string,
): AuthError {
  const code =
    error.status === 429 || error.code === 'RATE_LIMITED'
      ? AuthErrorCode.RATE_LIMITED
      : error.status === 503
        ? AuthErrorCode.SESSION_UNAVAILABLE
        : error.code === 'SIGN_OUT_BEFORE_IDENTITY_SWITCH'
          ? AuthErrorCode.SIGN_OUT_REQUIRED
          : ['INVALID_EMAIL_OR_PASSWORD', 'USER_NOT_FOUND'].includes(error.code ?? '')
            ? AuthErrorCode.INVALID_CREDENTIALS
            : error.code === 'INVALID_TOKEN' || error.code === 'TOKEN_EXPIRED'
              ? AuthErrorCode.INVALID_RESET_TOKEN
              : AuthErrorCode.GENERIC;
  return new AuthError(code, { operation, status: error.status ?? null });
}
