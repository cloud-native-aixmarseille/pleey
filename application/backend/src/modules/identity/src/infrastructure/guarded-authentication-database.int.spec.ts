import { authAccounts, authSessions, identityRetirements, users } from '@pleey/backend-database/schema';
import { and, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { NativeAuthenticationFixture } from '../test-utils/fixtures/integration/native-authentication.fixture.js';
import { finalizeImportedAccounts } from './finalize-imported-accounts.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
const password = 'Synthetic-password-for-native-auth-tests';

describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider native identity authority', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'keeps one enabled administrator under competing native demotions and suspensions',
    async () => {
      const fixture = new NativeAuthenticationFixture();
      try {
        const auth = await fixture.open(url);
        const first = await auth.api.createUser({
          body: { name: 'first-admin', email: 'first@example.test', password, role: 'admin' },
        });
        const firstLogin = await auth.api.signInEmail({
          body: { email: 'first@example.test', password },
          asResponse: true,
        });
        const second = await auth.api.createUser({
          body: { name: 'second-admin', email: 'second@example.test', password, role: 'admin' },
          headers: fixture.headers(firstLogin),
        });
        const secondLogin = await auth.api.signInEmail({
          body: { email: 'second@example.test', password },
          asResponse: true,
        });
        const outcomes = await Promise.allSettled([
          auth.api.setRole({ body: { userId: second.user.id, role: 'user' }, headers: fixture.headers(firstLogin) }),
          auth.api.banUser({ body: { userId: first.user.id }, headers: fixture.headers(secondLogin) }),
        ]);
        expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        const enabled = await fixture.database
          .select()
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.banned, false)));
        expect(enabled).toHaveLength(1);
        const activeHeaders =
          enabled[0].id === first.user.id ? fixture.headers(firstLogin) : fixture.headers(secondLogin);
        await expect(
          auth.api.setRole({ body: { userId: enabled[0].id, role: 'user' }, headers: activeHeaders }),
        ).rejects.toMatchObject({ body: { code: 'LAST_ENABLED_ADMINISTRATOR' } });
        await expect(
          auth.api.impersonateUser({ body: { userId: first.user.id }, headers: activeHeaders }),
        ).rejects.toThrow();
        await expect(
          auth.api.removeUser({ body: { userId: second.user.id }, headers: activeHeaders }),
        ).rejects.toThrow();
        await expect(
          auth.api.createUser({ body: { name: 'bypass', email: 'bypass@example.test', password, role: 'admin' } }),
        ).rejects.toThrow();
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'rejects a native administrative write when its session was revoked after endpoint authorization',
    async () => {
      const fixture = new NativeAuthenticationFixture();
      const gates = new EventEmitter();
      const inspected = once(gates, 'inspected');
      const resume = once(gates, 'resume');
      try {
        const auth = await fixture.open(url);
        await auth.api.createUser({ body: { name: 'admin', email: 'admin@example.test', password, role: 'admin' } });
        const login = await auth.api.signInEmail({ body: { email: 'admin@example.test', password }, asResponse: true });
        const headers = fixture.headers(login);
        const target = await auth.api.signUpEmail({ body: { name: 'target', email: 'target@example.test', password } });
        fixture.beforeUserUpdate = async () => {
          gates.emit('inspected');
          await resume;
        };
        const change = auth.api.banUser({ body: { userId: target.user.id }, headers });
        const rejected = expect(change).rejects.toMatchObject({ body: { code: 'SESSION_REVOKED' } });
        await inspected;
        await auth.api.signOut({ headers });
        gates.emit('resume');
        await rejected;
        expect(
          await fixture.database.select({ banned: users.banned }).from(users).where(eq(users.id, target.user.id)),
        ).toEqual([{ banned: false }]);
      } finally {
        gates.emit('resume');
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'orders native session revocation with a protected write and rejects retired guest renewal',
    async () => {
      const fixture = new NativeAuthenticationFixture();
      try {
        const auth = await fixture.open(url);
        const response = await auth.api.signUpEmail({
          body: { name: 'player', email: 'player@example.test', password },
          asResponse: true,
        });
        expect(response.status).toBe(200);
        const headers = fixture.headers(response);
        const session = await auth.api.getSession({ headers });
        if (!session) throw new Error('Expected the native signup session');
        const gates = new EventEmitter();
        const locked = once(gates, 'locked');
        const release = once(gates, 'release');
        const write = fixture.database.transaction(async (transaction) => {
          await transaction.select().from(users).where(eq(users.id, session.user.id)).for('update');
          gates.emit('locked');
          await release;
          const [live] = await transaction.select().from(authSessions).where(eq(authSessions.id, session.session.id));
          expect(live).toBeDefined();
          await transaction
            .update(users)
            .set({ username: 'committed-before-revocation' })
            .where(eq(users.id, session.user.id));
        });
        await locked;
        const revoke = auth.api.signOut({ headers });
        gates.emit('release');
        await Promise.all([write, revoke]);
        expect(await auth.api.getSession({ headers })).toBeNull();
        expect(await fixture.database.select().from(authSessions)).toEqual([]);

        const guestResponse = await auth.api.signInAnonymous({ asResponse: true });
        const guestHeaders = fixture.headers(guestResponse);
        const guest = await auth.api.getSession({ headers: guestHeaders });
        if (!guest) throw new Error('Expected the native anonymous session');
        expect(guest.user.isAnonymous).toBe(true);
        await fixture.database.insert(identityRetirements).values({ userId: guest.user.id });
        await fixture.database
          .update(authSessions)
          .set({
            updatedAt: new Date(Date.now() - 2 * 86400_000),
            expiresAt: new Date(Date.now() + 5 * 86400_000),
          })
          .where(eq(authSessions.id, guest.session.id));
        const refreshed = await auth.api.getSession({ headers: guestHeaders, method: 'POST', asResponse: true });
        expect(refreshed.status).toBe(401);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'initializes imported accounts once and uses native single-use recovery with session revocation',
    async () => {
      const fixture = new NativeAuthenticationFixture();
      try {
        const auth = await fixture.open(url);
        const id = uuidv7();
        await fixture.database.insert(users).values({ id, username: 'imported', email: 'imported@example.test' });
        await fixture.database
          .insert(authAccounts)
          .values({ userId: id, accountId: id, providerId: 'credential', password: null });
        await finalizeImportedAccounts(fixture.database);
        const [initialized] = await fixture.database.select().from(authAccounts);
        expect(initialized.password).toBeTruthy();
        expect(initialized.password).not.toMatch(/^\$2/);
        await auth.api.requestPasswordReset({ body: { email: 'imported@example.test' } });
        expect(fixture.resetLinks).toHaveLength(1);
        await auth.api.resetPassword({ body: { token: fixture.resetLinks[0].token, newPassword: password } });
        const response = await auth.api.signInEmail({
          body: { email: 'imported@example.test', password },
          asResponse: true,
        });
        expect(response.status).toBe(200);
        const headers = fixture.headers(response);
        await finalizeImportedAccounts(fixture.database);
        expect((await auth.api.getSession({ headers }))?.user.id).toBe(id);
        await auth.api.requestPasswordReset({ body: { email: 'imported@example.test' } });
        const outcomes = await Promise.allSettled([
          auth.api.resetPassword({ body: { token: fixture.resetLinks[1].token, newPassword: `${password}-new` } }),
          auth.api.resetPassword({ body: { token: fixture.resetLinks[1].token, newPassword: `${password}-new` } }),
        ]);
        expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        expect(await auth.api.getSession({ headers })).toBeNull();
        expect(await fixture.database.select({ verified: users.emailVerified }).from(users)).toEqual([
          { verified: false },
        ]);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );
});

import { EventEmitter, once } from 'node:events';
