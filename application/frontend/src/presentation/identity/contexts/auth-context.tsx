import { createContext, type PropsWithChildren, useContext } from 'react';
import type { IdentityLinking, IdentityLinkingChoice } from '../../../domains/identity/entities/identity-linking';
import { IdentitySessionStatus } from '../../../domains/identity/entities/identity-session-status';
import type { User } from '../../../domains/identity/entities/user';
import type { UpdateProfileInput } from '../../../domains/identity/ports/auth-repository';
import { AuthProviderRequiredError } from '../../../domains/shared/errors/auth-provider-required-error.js';

interface SignInFormState {
  readonly email: string;
  readonly password: string;
  readonly linkGuest?: boolean;
}

interface RegisterFormState {
  readonly captchaToken: string;
  readonly username: string;
  readonly email: string;
  readonly password: string;
  readonly linkGuest?: boolean;
}

export interface AuthContextValue {
  readonly user: User | null;
  readonly identity: { readonly userId: string; readonly sessionId: string; readonly anonymous: boolean } | null;
  readonly sessionStatus: IdentitySessionStatus;
  readonly linking: IdentityLinking | null;
  readonly hasLinkIntent: boolean;
  readonly identityBusy: boolean;
  checkSession(): Promise<void>;
  ensureGuest(signal: AbortSignal): Promise<void>;
  refreshLink(): Promise<void>;
  decideLink(choice: IdentityLinkingChoice): Promise<void>;
  readonly hasRestoredSession: boolean;
  requestPasswordReset(email: string, locale: string, captchaToken: string): Promise<void>;
  resetPassword(token: string, password: string): Promise<void>;
  signIn(input: SignInFormState): Promise<void>;
  register(input: RegisterFormState): Promise<void>;
  signOut(): Promise<void>;
  updateProfile(input: UpdateProfileInput): Promise<void>;
  regenerateAvatar(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps extends PropsWithChildren {
  readonly value: AuthContextValue;
}

export function AuthProvider({ children, value }: AuthProviderProps) {
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);

  if (!value) {
    throw new AuthProviderRequiredError({
      consumer: 'useAuth',
      contextName: 'AuthContext',
    });
  }

  return value;
}
