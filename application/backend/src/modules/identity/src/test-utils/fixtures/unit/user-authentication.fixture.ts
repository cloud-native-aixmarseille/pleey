import type { User } from '../../../domain/entities/user.js';
import { UserAuthentication } from '../../../domain/entities/user-authentication.js';
import { createUserFixture } from './user.fixture.js';

export function createUserAuthenticationFixture(
  params: {
    user?: User;
    password?: string;
    sessionId?: string | null;
    refreshTokenHash?: string | null;
    refreshTokenExpiresAt?: Date | null;
  } = {},
): UserAuthentication {
  return new UserAuthentication(
    params.user ?? createUserFixture(),
    params.password ?? 'hashed-password',
    params.refreshTokenHash ?? null,
    params.refreshTokenExpiresAt ?? null,
    params.sessionId ?? null,
  );
}
