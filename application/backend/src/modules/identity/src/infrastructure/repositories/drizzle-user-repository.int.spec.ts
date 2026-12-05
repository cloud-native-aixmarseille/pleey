import { authSessions, media, users } from '@pleey/backend-database/schema';
import { Media } from '@pleey/backend-media/contracts';
import type { UserId } from '@pleey/domain/identity';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { NativeAuthenticationFixture } from '../../test-utils/fixtures/integration/native-authentication.fixture.js';
import { DrizzleUserRepository } from './drizzle-user-repository.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzleUserRepository', () => {
  describe.each([
    { provider: 'PGlite', url: undefined, enabled: true },
    { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
  ])('$provider registered profiles', ({ url, enabled }) => {
    it.skipIf(!enabled)(
      'filters native guests and guards avatar replacement with the current session',
      async () => {
        const fixture = new NativeAuthenticationFixture();
        try {
          const auth = await fixture.open(url);
          const signup = await auth.api.signUpEmail({
            body: { name: 'profile', email: 'profile@example.test', password: 'Native-profile-password' },
            asResponse: true,
          });
          const headers = fixture.headers(signup);
          const identity = await auth.api.getSession({ headers });
          if (!identity) throw new Error('Expected native session');
          const repository = new DrizzleUserRepository(fixture.database);
          const guest = await auth.api.signInAnonymous();
          expect(await repository.findByEmail(guest.user.email)).toBeNull();
          expect(await repository.findByUsername(guest.user.name)).toBeNull();
          const profile = await repository.findById(identity.user.id as UserId);
          expect(profile).toMatchObject({ username: 'profile', email: 'profile@example.test', avatar: null });
          expect(profile).not.toHaveProperty('password');
          const authority = { userId: identity.user.id, sessionId: identity.session.id };
          const first = await repository.updateAvatar(
            authority,
            new Media(null, 'image/svg+xml', Buffer.from('<svg>first</svg>')),
          );
          const second = await repository.updateAvatar(
            authority,
            new Media(null, 'image/svg+xml', Buffer.from('<svg>second</svg>')),
          );
          expect(second.avatar?.content.toString()).toBe('<svg>second</svg>');
          expect(second.avatar?.id).not.toBe(first.avatar?.id);
          expect(await fixture.database.select().from(media)).toHaveLength(1);
          await auth.api.signOut({ headers });
          await expect(
            repository.updateAvatar(authority, new Media(null, 'image/svg+xml', Buffer.from('<svg>revoked</svg>'))),
          ).rejects.toThrow('SESSION_REVOKED');
          expect(await fixture.database.select().from(media)).toHaveLength(1);
          expect(
            await fixture.database.select().from(authSessions).where(eq(authSessions.userId, authority.userId)),
          ).toEqual([]);
          await fixture.database.update(users).set({ deletedAt: new Date() }).where(eq(users.id, authority.userId));
          expect(await repository.findById(identity.user.id as UserId)).toBeNull();
        } finally {
          await fixture.close();
        }
      },
      30_000,
    );
  });
});
