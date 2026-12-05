import type { PaginatedResult, PaginationQuery } from '@pleey/domain/pagination';
import type { IdentityAccessResult, IdentityLinking, IdentityLinkingChoice } from '../entities/identity-linking';
import type { User } from '../entities/user';
import type { UserSessionOverview } from '../entities/user-session-details';

export interface UpdateProfileInput {
  readonly username?: string;
  readonly email?: string;
}

export type UserGameHistoryPage = PaginatedResult<{
  readonly partyId: string;
  readonly title: string;
  readonly gameType: string;
  readonly status: string;
  readonly createdAt: string;
  readonly role: string;
  readonly points: number | null;
}>;

export interface AuthRepository {
  currentUser(): Promise<User>;
  requestPasswordReset(email: string, locale: string, captchaToken: string): Promise<void>;
  resetPassword(token: string, password: string): Promise<void>;
  gameHistory(query: PaginationQuery): Promise<UserGameHistoryPage>;
  sessions(query: PaginationQuery): Promise<UserSessionOverview>;
  revokeSession(sessionId: string): Promise<void>;
  revokeOtherSessions(): Promise<void>;
  login(email: string, password: string, linkIntentId?: string): Promise<IdentityAccessResult>;
  register(
    username: string,
    email: string,
    password: string,
    captchaToken: string,
    linkIntentId?: string,
  ): Promise<IdentityAccessResult>;
  readLink(intentId: string): Promise<IdentityLinking>;
  decideLink(intentId: string, generation: number, choice: IdentityLinkingChoice): Promise<IdentityLinking>;
  updateProfile(input: UpdateProfileInput): Promise<User>;
  regenerateAvatar(): Promise<User>;
  logout(): Promise<void>;
}

export const AuthRepositoryToken = Symbol('AuthRepository');
