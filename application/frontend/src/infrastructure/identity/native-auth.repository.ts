import {
  IdentityTransferConflictKind,
  IdentityTransferEffectKind,
  IdentityTransferState,
} from '@pleey/domain/identity';
import type { PaginationQuery } from '@pleey/domain/pagination';
import { inject, injectable } from 'inversify';
import { UserIdentifier } from '../../application/identity/shared/services/identifiers/user-identifier';
import {
  type IdentityAccessResult,
  IdentityAccessResultKind,
  type IdentityLinking,
  type IdentityLinkingChoice,
} from '../../domains/identity/entities/identity-linking';
import type { User } from '../../domains/identity/entities/user';
import type { UserSessionDetails, UserSessionOverview } from '../../domains/identity/entities/user-session-details';
import { AuthError } from '../../domains/identity/errors/auth-error';
import { AuthErrorCode } from '../../domains/identity/errors/auth-error-code';
import type { AuthRepository, UpdateProfileInput } from '../../domains/identity/ports/auth-repository';
import { GraphqlClient } from '../graphql/client/graphql-client';
import { MyGameHistoryDocument, RegenerateAvatarDocument } from '../graphql/generated/graphql';
import {
  NativeAuthenticationClient,
  type NativeBrowserSession,
  nativeAuthenticationError,
} from './native-authentication-client';

@injectable()
export class NativeAuthRepository implements AuthRepository {
  constructor(
    @inject(NativeAuthenticationClient) private readonly authentication: NativeAuthenticationClient,
    @inject(GraphqlClient) private readonly graphql: GraphqlClient,
    @inject(UserIdentifier) private readonly identifiers: UserIdentifier,
  ) {}

  user(session: NativeBrowserSession): User | null {
    if (session.user.isAnonymous) return null;
    const user = session.user;
    return {
      id: this.identifiers.parse(user.id),
      username: user.name,
      email: user.email,
      createdAt: new Date(user.createdAt).toISOString(),
      avatarUri: user.avatarMediaId
        ? `/api/avatars/users/${user.id}?v=${encodeURIComponent(user.avatarMediaId)}`
        : null,
    };
  }

  async currentUser(): Promise<User> {
    const session = await this.authentication.check();
    const user = session ? this.user(session) : null;
    if (!user) throw new AuthError(AuthErrorCode.UNAUTHORIZED, { operation: 'currentUser' });
    return user;
  }

  async login(email: string, password: string, linkIntentId?: string): Promise<IdentityAccessResult> {
    const sourceSessionId = this.authentication.sessionKey;
    const response = await this.authentication.client.signIn.email({
      email,
      password,
      fetchOptions: { headers: linkIntentId ? { 'x-pleey-link-intent': linkIntentId } : {} },
    });
    if (response.error) throw nativeAuthenticationError(response.error, 'signIn');
    return this.accessResult(response.data, sourceSessionId);
  }

  async register(
    username: string,
    email: string,
    password: string,
    captchaToken: string,
    linkIntentId?: string,
  ): Promise<IdentityAccessResult> {
    const sourceSessionId = this.authentication.sessionKey;
    const response = await this.authentication.client.signUp.email({
      name: username,
      email,
      password,
      fetchOptions: {
        headers: { 'x-pleey-captcha': captchaToken, ...(linkIntentId ? { 'x-pleey-link-intent': linkIntentId } : {}) },
      },
    });
    if (response.error) throw nativeAuthenticationError(response.error, 'register');
    return this.accessResult(response.data, sourceSessionId);
  }

  async logout(): Promise<void> {
    const response = await this.authentication.client.signOut();
    if (response.error) throw nativeAuthenticationError(response.error, 'signOut');
    if (await this.authentication.check())
      throw new AuthError(AuthErrorCode.SESSION_UNAVAILABLE, { operation: 'confirmSignOut' });
  }

  async requestPasswordReset(email: string, locale: string, captchaToken: string): Promise<void> {
    const response = await this.authentication.client.requestPasswordReset({
      email,
      fetchOptions: { headers: { 'accept-language': locale, 'x-pleey-captcha': captchaToken } },
    });
    if (response.error) throw nativeAuthenticationError(response.error, 'requestPasswordReset');
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const response = await this.authentication.client.resetPassword({ token, newPassword: password });
    if (response.error) throw nativeAuthenticationError(response.error, 'resetPassword');
    await this.authentication.check();
  }

  async updateProfile(input: UpdateProfileInput): Promise<User> {
    const identity = await this.authentication.check();
    if (!identity || identity.user.isAnonymous)
      throw new AuthError(AuthErrorCode.UNAUTHORIZED, { operation: 'updateProfile' });
    const sessionId = identity.session.id;
    if (input.username !== undefined) {
      const result = await this.authentication.client.updateUser({ name: input.username });
      if (result.error) throw nativeAuthenticationError(result.error, 'updateProfile');
      this.requireSession(sessionId, 'updateProfile');
    }
    if (input.email !== undefined) {
      const result = await this.authentication.client.changeEmail({ newEmail: input.email });
      if (result.error) throw nativeAuthenticationError(result.error, 'changeEmail');
      this.requireSession(sessionId, 'changeEmail');
    }
    const user = await this.currentUser();
    this.requireSession(sessionId, 'updateProfile');
    return user;
  }

  async regenerateAvatar(): Promise<User> {
    await this.graphql.request(RegenerateAvatarDocument);
    return this.currentUser();
  }

  async gameHistory(query: PaginationQuery) {
    return (await this.graphql.request(MyGameHistoryDocument, { input: query })).myGameHistory;
  }

  async sessions(query: PaginationQuery): Promise<UserSessionOverview> {
    const session = await this.authentication.check();
    if (!session || session.user.isAnonymous)
      throw new AuthError(AuthErrorCode.UNAUTHORIZED, { operation: 'sessions' });
    const response = await this.authentication.client.listSessions();
    if (response.error) throw nativeAuthenticationError(response.error, 'sessions');
    if (session.session.id !== this.authentication.sessionKey)
      throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operation: 'sessions' });
    const other = response.data
      .filter((candidate) => candidate.id !== session.session.id)
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
    const pageSize = Math.max(1, Math.min(100, query.pageSize ?? 5));
    const page = Math.max(1, Math.min(query.page ?? 1, Math.max(1, Math.ceil(other.length / pageSize))));
    const project = (value: NativeBrowserSession['session']): UserSessionDetails => ({
      id: value.id,
      createdAt: new Date(value.createdAt).toISOString(),
      lastActiveAt: new Date(value.updatedAt).toISOString(),
      expiresAt: new Date(value.expiresAt).toISOString(),
      ipAddress: value.ipAddress ?? null,
      userAgent: value.userAgent ?? null,
    });
    return {
      currentSession: project(session.session),
      otherSessions: {
        items: other.slice((page - 1) * pageSize, page * pageSize).map(project),
        page,
        pageSize,
        totalCount: other.length,
        overallCount: other.length,
        totalPages: Math.ceil(other.length / pageSize),
      },
    };
  }

  async revokeSession(sessionId: string): Promise<void> {
    const currentSessionId = this.authentication.sessionKey;
    const list = await this.authentication.client.listSessions();
    if (list.error) throw nativeAuthenticationError(list.error, 'listSessions');
    this.requireSession(currentSessionId, 'revokeSession');
    const session = list.data.find((candidate) => candidate.id === sessionId);
    if (!session) return;
    const result = await this.authentication.client.revokeSession({ token: session.token });
    if (result.error) throw nativeAuthenticationError(result.error, 'revokeSession');
  }

  async revokeOtherSessions(): Promise<void> {
    const result = await this.authentication.client.revokeOtherSessions();
    if (result.error) throw nativeAuthenticationError(result.error, 'revokeOtherSessions');
  }

  private requireSession(sessionId: string | null, operation: string): void {
    if (!sessionId || sessionId !== this.authentication.sessionKey)
      throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operation });
  }

  async readLink(intentId: string): Promise<IdentityLinking> {
    return this.linkRequest(intentId);
  }
  async decideLink(intentId: string, generation: number, choice: IdentityLinkingChoice): Promise<IdentityLinking> {
    return this.linkRequest(intentId, { generation, choice });
  }

  private async linkRequest(
    intentId: string,
    decision?: { generation: number; choice: IdentityLinkingChoice },
  ): Promise<IdentityLinking> {
    const sessionId = this.authentication.sessionKey;
    const response = await fetch(
      `/api/identity/transfers/${encodeURIComponent(intentId)}${decision ? '/decision' : ''}`,
      {
        method: decision ? 'POST' : 'GET',
        credentials: 'include',
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
        ...(decision ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(decision) } : {}),
      },
    );
    if (!response.ok) throw nativeAuthenticationError({ status: response.status }, 'identityLinking');
    const view = await response.json();
    if (sessionId !== this.authentication.sessionKey)
      throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operation: 'identityLinking' });
    return this.linkView(view);
  }

  private async accessResult(value: unknown, sourceSessionId: string | null): Promise<IdentityAccessResult> {
    if (
      value &&
      typeof value === 'object' &&
      'status' in value &&
      value.status === 'identity-transfer-pending' &&
      'transfer' in value
    ) {
      if (sourceSessionId !== this.authentication.sessionKey)
        throw new AuthError(AuthErrorCode.SESSION_CHANGED, { operation: 'identityLinking' });
      return { kind: IdentityAccessResultKind.LINKING, transfer: this.linkView(value.transfer) };
    }
    await this.currentUser();
    return { kind: IdentityAccessResultKind.AUTHENTICATED };
  }

  private linkView(value: unknown): IdentityLinking {
    if (!value || typeof value !== 'object')
      throw new AuthError(AuthErrorCode.INVALID_RESPONSE, { operation: 'identityLinking' });
    const view = value as Record<string, unknown>;
    const states = Object.values(IdentityTransferState);
    if (
      typeof view.id !== 'string' ||
      typeof view.generation !== 'number' ||
      !Number.isSafeInteger(view.generation) ||
      !states.includes(view.state as IdentityLinking['state']) ||
      typeof view.expiresAt !== 'string' ||
      !Array.isArray(view.committedEffects)
    ) {
      throw new AuthError(AuthErrorCode.INVALID_RESPONSE, { operation: 'identityLinking' });
    }
    const conflict =
      view.consent && typeof view.consent === 'object' && 'conflict' in view.consent ? view.consent.conflict : null;
    const kind = conflict && typeof conflict === 'object' && 'kind' in conflict ? conflict.kind : null;
    if (
      kind !== null &&
      kind !== IdentityTransferConflictKind.SAME_PARTY &&
      kind !== IdentityTransferConflictKind.OTHER_ACTIVE_PARTY
    )
      throw new AuthError(AuthErrorCode.INVALID_RESPONSE, { operation: 'identityLinking' });
    const target = conflict && typeof conflict === 'object' && 'target' in conflict ? conflict.target : null;
    const partyId = target && typeof target === 'object' && 'partyId' in target ? target.partyId : null;
    if (kind && typeof partyId !== 'string')
      throw new AuthError(AuthErrorCode.INVALID_RESPONSE, { operation: 'identityLinking' });
    const committedEffects = view.committedEffects.map((effect: unknown) => {
      if (
        !effect ||
        typeof effect !== 'object' ||
        !('kind' in effect) ||
        !('partyId' in effect) ||
        typeof effect.partyId !== 'string' ||
        !Object.values(IdentityTransferEffectKind).some((kind) => kind === effect.kind)
      ) {
        throw new AuthError(AuthErrorCode.INVALID_RESPONSE, { operation: 'identityLinking' });
      }
      return { kind: effect.kind as IdentityLinking['committedEffects'][number]['kind'], partyId: effect.partyId };
    });
    return {
      id: view.id,
      generation: view.generation,
      state: view.state as IdentityLinking['state'],
      expiresAt: view.expiresAt,
      conflict: kind ? { kind, partyId: partyId as string } : null,
      committedEffects,
      partialEffects: committedEffects.length > 0,
    };
  }
}
