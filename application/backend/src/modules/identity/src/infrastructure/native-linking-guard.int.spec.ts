import { authSessions, identityTransfers, partyParticipants, scores } from '@pleey/backend-database/schema';
import { IdentityTransferChoice, IdentityTransferConflictKind, IdentityTransferState } from '@pleey/domain/identity';
import { PartyParticipantStatus } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import { IdentityMaintenanceFixture } from '../test-utils/fixtures/integration/identity-maintenance.fixture.js';
import { LINK_INTENT_HEADER } from './native-linking-guard.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
const password = 'Synthetic-native-linking-password';

describe.each([
  { provider: 'PGlite', url: undefined, enabled: true },
  { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
])('$provider native account linking', ({ url, enabled }) => {
  it.skipIf(!enabled)(
    'keeps guest authority and separate histories when the account already participated',
    async () => {
      const fixture = new IdentityMaintenanceFixture();
      try {
        await fixture.open(url);
        const auth = fixture.configuredAuthentication();
        const accountResponse = await auth.api.signUpEmail({
          body: { name: 'account', email: 'account@example.test', password },
          asResponse: true,
        });
        const account = await auth.api.getSession({ headers: fixture.headers(accountResponse) });
        const guestResponse = await auth.api.signInAnonymous({ asResponse: true });
        const guestHeaders = fixture.headers(guestResponse);
        const guest = await auth.api.getSession({ headers: guestHeaders });
        if (!guest || !account) throw new Error('Expected native sessions');
        const source = await fixture.participation(guest.user.id, null);
        const [target] = await fixture.database
          .insert(partyParticipants)
          .values({
            partyId: source.partyId,
            userId: account.user.id,
            activePlayerClaim: false,
            status: PartyParticipantStatus.LEFT,
          })
          .returning();
        await fixture.database.insert(scores).values([
          { partyId: source.partyId, participantId: source.id, points: 400 },
          { partyId: source.partyId, participantId: target.id, points: 800 },
        ]);
        const intentId = uuidv7();
        guestHeaders.set(LINK_INTENT_HEADER, intentId);
        const response = await auth.api.signInEmail({
          headers: guestHeaders,
          body: { email: 'account@example.test', password },
          asResponse: true,
        });
        expect(response.status).toBe(200);
        expect(response.headers.getSetCookie()).toEqual([]);
        expect(await response.json()).toMatchObject({
          status: 'identity-transfer-pending',
          transfer: {
            id: intentId,
            state: IdentityTransferState.NEEDS_DECISION,
            consent: { conflict: { kind: IdentityTransferConflictKind.SAME_PARTY }, choice: null },
          },
        });
        expect((await auth.api.getSession({ headers: guestHeaders }))?.user.id).toBe(guest.user.id);
        expect(
          await fixture.database.select().from(authSessions).where(eq(authSessions.userId, account.user.id)),
        ).toHaveLength(1);
        const authority = { userId: guest.user.id, sessionId: guest.session.id };
        const pending = await fixture.transfers.read(authority, intentId);
        await fixture.transfers.decide(authority, intentId, pending.generation, IdentityTransferChoice.CANCEL);
        expect(await fixture.transfers.next(intentId)).toBeNull();
        expect(await fixture.database.select().from(scores).orderBy(scores.points)).toMatchObject([
          { participantId: source.id, points: 400 },
          { participantId: target.id, points: 800 },
        ]);
        expect(
          await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, source.id)),
        ).toMatchObject([{ userId: guest.user.id, activePlayerClaim: true }]);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );

  it.skipIf(!enabled)(
    'publishes a conflict-free native signup only after proof and suppresses a failed linking response',
    async () => {
      const fixture = new IdentityMaintenanceFixture();
      try {
        await fixture.open(url);
        const auth = fixture.configuredAuthentication();
        const guestResponse = await auth.api.signInAnonymous({ asResponse: true });
        const guestHeaders = fixture.headers(guestResponse);
        guestHeaders.set(LINK_INTENT_HEADER, uuidv7());
        const signup = await auth.api.signUpEmail({
          headers: guestHeaders,
          body: { name: 'linked', email: 'linked@example.test', password },
          asResponse: true,
        });
        expect(signup.status).toBe(200);
        const accountHeaders = fixture.headers(signup);
        const account = await auth.api.getSession({ headers: accountHeaders });
        expect(account?.user.isAnonymous).toBe(false);
        expect(await fixture.database.select().from(identityTransfers)).toMatchObject([
          { state: IdentityTransferState.COMPLETED, targetUserId: account?.user.id },
        ]);
        await expect(
          auth.api.signInEmail({
            headers: accountHeaders,
            body: { email: 'linked@example.test', password },
            asResponse: true,
          }),
        ).rejects.toMatchObject({ statusCode: 409, body: { code: 'SIGN_OUT_BEFORE_IDENTITY_SWITCH' } });
        expect((await auth.api.getSession({ headers: accountHeaders }))?.user.id).toBe(account?.user.id);
        expect(
          (await auth.api.requestPasswordReset({ body: { email: 'linked@example.test' }, asResponse: true })).status,
        ).toBe(400);

        const anotherGuestResponse = await auth.api.signInAnonymous({ asResponse: true });
        const anotherGuestHeaders = fixture.headers(anotherGuestResponse);
        const anotherGuest = await auth.api.getSession({ headers: anotherGuestHeaders });
        const intentId = uuidv7();
        anotherGuestHeaders.set(LINK_INTENT_HEADER, intentId);
        vi.spyOn(fixture.transfers, 'verify').mockRejectedValueOnce(new Error('PROOF_COMMIT_FAILED'));
        const failed = await auth.api.signUpEmail({
          headers: anotherGuestHeaders,
          body: { name: 'retained-account', email: 'retained@example.test', password },
          asResponse: true,
        });
        expect(failed.headers.getSetCookie()).toEqual([]);
        const body = await failed.json();
        expect(body).not.toHaveProperty('token');
        expect(body).not.toHaveProperty('user');
        expect((await auth.api.getSession({ headers: anotherGuestHeaders }))?.user.id).toBe(anotherGuest?.user.id);
        expect(
          await fixture.database.select().from(identityTransfers).where(eq(identityTransfers.id, intentId)),
        ).toMatchObject([{ state: IdentityTransferState.PREPARED, targetUserId: null }]);
        // Native account creation can precede the failed hook. It remains a valid account.
        expect(
          (await auth.api.signInEmail({ body: { email: 'retained@example.test', password }, asResponse: true })).status,
        ).toBe(200);
      } finally {
        await fixture.close();
      }
    },
    30_000,
  );
});
