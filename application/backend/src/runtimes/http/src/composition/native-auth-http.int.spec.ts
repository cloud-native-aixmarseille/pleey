import { authRateLimits, authSessions, users } from '@pleey/backend-database/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { NativeAuthHttpFixture } from '../test-utils/fixtures/integration/native-auth-http.fixture.js';

describe('Native authentication on the Nest NodeAdapter', () => {
  it.skipIf(!process.env.PLEEY_TEST_DATABASE_URL)(
    'admits a 200-player shared-IP burst while retaining account and network protection',
    async () => {
      // The production HTTP/native-auth/database boundary must count concurrent requests correctly.
      const fixture = new NativeAuthHttpFixture();
      const errorLog = vi.spyOn(console, 'error');
      // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
      try {
        const { application } = await fixture.open(process.env.PLEEY_TEST_DATABASE_URL);
        const headers = { origin: 'http://localhost:3000' };
        const guests = await Promise.all(
          Array.from({ length: 200 }, () =>
            application.inject({
              method: 'POST',
              url: '/api/auth/sign-in/anonymous',
              headers,
              payload: {},
            }),
          ),
        );
        expect(guests.map((response) => response.statusCode)).toEqual(Array(200).fill(200));
        expect(new Set(guests.map((response) => response.json().user.id)).size).toBe(200);
        const nativeCounters = await fixture.identity.database.select().from(authRateLimits);
        expect(nativeCounters).toHaveLength(1);
        expect(nativeCounters[0].count).toBe(200);
        // Reaching the network ceiling still blocks guest creation, even with no account key.
        await fixture.identity.database
          .update(authRateLimits)
          .set({ count: 400 })
          .where(eq(authRateLimits.id, nativeCounters[0].id));
        const networkBlocked = await application.inject({
          method: 'POST',
          url: '/api/auth/sign-in/anonymous',
          headers,
          payload: {},
        });
        expect(networkBlocked.statusCode).toBe(429);
        expect(Number(networkBlocked.headers['x-retry-after'])).toBeGreaterThan(0);
        expect(await fixture.identity.database.select().from(users)).toHaveLength(200);

        const account = { name: 'Protected', email: 'protected@example.test', password: 'Native-http-password' };
        expect(
          (await application.inject({ method: 'POST', url: '/api/auth/sign-up/email', headers, payload: account }))
            .statusCode,
        ).toBe(200);
        // Signup uses one account-budget point. Case changes cannot create a fresh budget.
        for (let attempt = 0; attempt < 9; attempt++) {
          expect(
            (
              await application.inject({
                method: 'POST',
                url: '/api/auth/sign-in/email',
                headers,
                payload: {
                  email: attempt % 2 ? account.email.toUpperCase() : account.email,
                  password: 'Incorrect-password',
                },
              })
            ).statusCode,
          ).toBe(401);
        }
        const accountBlocked = await application.inject({
          method: 'POST',
          url: '/api/auth/sign-in/email',
          headers,
          payload: { email: account.email, password: account.password },
        });
        expect(accountBlocked.statusCode).toBe(429);
        expect(accountBlocked.json()).toMatchObject({ code: 'RATE_LIMITED' });
        expect(Number(accountBlocked.headers['retry-after'])).toBeGreaterThan(0);
        const independent = { ...account, name: 'Independent', email: 'independent@example.test' };
        expect(
          (await application.inject({ method: 'POST', url: '/api/auth/sign-up/email', headers, payload: independent }))
            .statusCode,
        ).toBe(200);
        expect(
          (
            await application.inject({
              method: 'POST',
              url: '/api/auth/sign-in/email',
              headers,
              payload: { email: independent.email, password: independent.password },
            })
          ).statusCode,
        ).toBe(200);
        const registered = await fixture.registeredVenue();
        const signedIn = await Promise.all(
          registered.map((payload) =>
            application.inject({
              method: 'POST',
              url: '/api/auth/sign-in/email',
              headers,
              payload,
            }),
          ),
        );
        expect(signedIn.map((response) => response.statusCode)).toEqual(Array(200).fill(200));
        expect(errorLog).not.toHaveBeenCalled();
      } finally {
        errorLog.mockRestore();
        await fixture.close();
      }
    },
    30_000,
  );

  it('preserves cookies and statuses while enforcing origin, parser and proxy boundaries', async () => {
    const fixture = new NativeAuthHttpFixture();
    // Arrange + Act + Assert: exercise the native boundary and always release the fixture.
    try {
      const { application } = await fixture.open();
      const payload = { name: 'native-http', email: 'native-http@example.test', password: 'Native-http-password' };
      const forbidden = await application.inject({
        method: 'POST',
        url: '/api/auth/sign-up/email',
        headers: { origin: 'https://other.example.test', 'sec-fetch-site': 'cross-site' },
        payload,
      });
      expect(forbidden.statusCode).toBe(403);
      expect(forbidden.headers['x-content-type-options']).toBe('nosniff');
      expect(await fixture.identity.database.select().from(users)).toEqual([]);
      const created = await application.inject({
        method: 'POST',
        url: '/api/auth/sign-up/email',
        headers: {
          origin: 'http://localhost:3000',
          'x-pleey-client-ip': '203.0.113.99',
          'x-forwarded-for': '203.0.113.99',
        },
        payload,
      });
      expect(created.statusCode).toBe(200);
      const cookies = created.headers['set-cookie'];
      expect(cookies).toBeTruthy();
      const cookie = (Array.isArray(cookies) ? cookies : [String(cookies)])
        .map((value) => value.split(';')[0])
        .join('; ');
      expect(String(cookies)).toMatch(/httponly/i);
      expect(String(cookies)).toMatch(/samesite=lax/i);
      expect(
        await fixture.identity.database.select({ ip: authSessions.ipAddress }).from(authSessions),
      ).not.toMatchObject([{ ip: '203.0.113.99' }]);
      const protectedResponse = await application.inject({
        method: 'GET',
        url: '/qualification/private',
        headers: { cookie },
      });
      expect(protectedResponse.statusCode).toBe(200);
      expect(protectedResponse.json()).toMatchObject({ userId: created.json().user.id });
      const beforeRefresh = new Date(Date.now() + 5 * 24 * 3600_000);
      await fixture.identity.database
        .update(authSessions)
        .set({ expiresAt: beforeRefresh, updatedAt: new Date(Date.now() - 2 * 24 * 3600_000) })
        .where(eq(authSessions.userId, created.json().user.id));
      expect(
        (await application.inject({ method: 'GET', url: '/qualification/private', headers: { cookie } })).statusCode,
      ).toBe(200);
      const sessionRead = await application.inject({
        method: 'GET',
        url: '/api/auth/get-session',
        headers: { cookie },
      });
      expect(sessionRead.json().needsRefresh).toBe(true);
      expect(
        (await fixture.identity.database.select({ expiry: authSessions.expiresAt }).from(authSessions))[0].expiry,
      ).toEqual(beforeRefresh);
      const refreshed = await application.inject({
        method: 'POST',
        url: '/api/auth/get-session',
        headers: { cookie, origin: 'http://localhost:3000' },
        payload: {},
      });
      expect(refreshed.statusCode).toBe(200);
      expect(refreshed.headers['set-cookie']).toBeTruthy();
      expect(
        (
          await fixture.identity.database.select({ expiry: authSessions.expiresAt }).from(authSessions)
        )[0].expiry.getTime(),
      ).toBeGreaterThan(beforeRefresh.getTime());

      const graphql = await application.inject({
        method: 'POST',
        url: '/graphql',
        headers: { cookie, origin: 'http://localhost:3000' },
        payload: { query: '{ identity }' },
      });
      expect(graphql.statusCode).toBe(200);
      expect(graphql.json()).toEqual({ data: { identity: created.json().user.id } });
      const boundary = 'pleey-qualification-upload';
      const upload = [
        `--${boundary}`,
        'Content-Disposition: form-data; name="operations"',
        '',
        JSON.stringify({ query: 'mutation($file: Upload!) { upload(file: $file) }', variables: { file: null } }),
        `--${boundary}`,
        'Content-Disposition: form-data; name="map"',
        '',
        JSON.stringify({ 0: ['variables.file'] }),
        `--${boundary}`,
        'Content-Disposition: form-data; name="0"; filename="qualification.txt"',
        'Content-Type: text/plain',
        '',
        'native-multipart-content',
        `--${boundary}--`,
        '',
      ].join('\r\n');
      const uploaded = await application.inject({
        method: 'POST',
        url: '/graphql',
        headers: {
          cookie,
          origin: 'http://localhost:3000',
          'content-type': `multipart/form-data; boundary=${boundary}`,
          'apollo-require-preflight': 'true',
        },
        payload: upload,
      });
      expect(uploaded.statusCode).toBe(200);
      expect(uploaded.json()).toEqual({ data: { upload: 'native-multipart-content' } });

      for (const url of ['/qualification/json', '/api/auth/sign-in/email']) {
        const malformed = await application.inject({
          method: 'POST',
          url,
          headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
          payload: '{"secret-marker":',
        });
        expect(malformed.statusCode).toBe(400);
        expect(malformed.body).not.toContain('secret-marker');
      }
      const parsed = await application.inject({
        method: 'POST',
        url: '/qualification/json',
        payload: { value: 'parsed' },
      });
      expect(parsed.json()).toEqual({ value: 'parsed' });
      expect((await application.inject({ method: 'GET', url: '/qualification/stream' })).body).toBe('native-stream');
      const logout = await application.inject({
        method: 'POST',
        url: '/api/auth/sign-out',
        headers: { cookie, origin: 'http://localhost:3000' },
        payload: {},
      });
      expect(logout.statusCode).toBe(200);
      expect(
        (await application.inject({ method: 'GET', url: '/qualification/private', headers: { cookie } })).statusCode,
      ).toBe(401);
    } finally {
      await fixture.close();
    }
  }, 30_000);
});
