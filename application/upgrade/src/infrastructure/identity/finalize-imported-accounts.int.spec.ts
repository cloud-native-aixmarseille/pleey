import { authAccounts, users } from '@pleey/backend-database/schema';
import { NativeAuthenticationFixture } from '@pleey/backend-identity/testing';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { finalizeImportedAccounts } from './finalize-imported-accounts.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
const password = 'Synthetic-password-for-native-auth-tests';
describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider imported-account recovery', ({ url, enabled }) => {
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
