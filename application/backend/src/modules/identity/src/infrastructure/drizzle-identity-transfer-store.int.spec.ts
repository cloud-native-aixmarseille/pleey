import { authSessions, identityTransfers, partyParticipants } from '@pleey/backend-database/schema';
import {
  IdentityTransferChoice,
  IdentityTransferConflictKind,
  IdentityTransferEffectKind,
  IdentityTransferState,
} from '@pleey/domain/identity';
import { PartyParticipantStatus } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { IdentityMaintenanceFixture } from '../test-utils/fixtures/integration/identity-maintenance.fixture.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzleIdentityTransferStore', () => {
  describe.each([
    { provider: 'PGlite', url: undefined, enabled: true },
    { provider: 'PostgreSQL', url: serverUrl, enabled: Boolean(serverUrl) },
  ])('$provider durable linking decisions', ({ url, enabled }) => {
    it.skipIf(!enabled)(
      'requires fresh consent after a changed conflict and expires partial work without undoing it',
      async () => {
        const fixture = new IdentityMaintenanceFixture();
        try {
          const auth = await fixture.open(url);
          const accountResponse = await auth.api.signUpEmail({
            body: { name: 'account', email: 'account@example.test', password: 'Native-transfer-password' },
            asResponse: true,
          });
          const account = await auth.api.getSession({ headers: fixture.headers(accountResponse) });
          const guestResponse = await auth.api.signInAnonymous({ asResponse: true });
          const guestHeaders = fixture.headers(guestResponse);
          const guest = await auth.api.getSession({ headers: guestHeaders });
          if (!guest || !account) throw new Error('Expected native verified sessions');
          const source = await fixture.participation(guest.user.id, null);
          const other = await fixture.participation(account.user.id, null);
          const authority = { userId: guest.user.id, sessionId: guest.session.id };
          const intentId = uuidv7();
          await fixture.transfers.prepare(authority, intentId);
          await fixture.transfers.verify({
            intentId,
            source: authority,
            target: { userId: account.user.id, sessionId: account.session.id },
          });
          expect(await fixture.transfers.next(intentId)).toBeNull();
          const decision = await fixture.transfers.read(authority, intentId);
          expect(decision.consent).toMatchObject({
            conflict: {
              kind: IdentityTransferConflictKind.OTHER_ACTIVE_PARTY,
              target: { id: other.id, partyId: other.partyId },
            },
            choice: null,
          });
          await expect(
            fixture.transfers.decide(authority, intentId, decision.generation, IdentityTransferChoice.KEEP_ACCOUNT),
          ).rejects.toThrow('IDENTITY_TRANSFER_DECISION_CHANGED');
          await fixture.transfers.decide(
            authority,
            intentId,
            decision.generation,
            IdentityTransferChoice.LEAVE_OTHER_PARTY,
          );
          expect(await fixture.transfers.next(intentId)).toMatchObject({
            kind: IdentityTransferChoice.LEAVE_OTHER_PARTY,
            source: { id: source.id },
            target: { id: other.id },
          });

          await fixture.database
            .update(partyParticipants)
            .set({ controllerGeneration: 1 })
            .where(eq(partyParticipants.id, other.id));
          expect(await fixture.transfers.next(intentId)).toBeNull();
          const changed = await fixture.transfers.read(authority, intentId);
          expect(changed.consent).toMatchObject({ conflict: { target: { controllerGeneration: 1 } }, choice: null });
          await fixture.transfers.decide(
            authority,
            intentId,
            changed.generation,
            IdentityTransferChoice.LEAVE_OTHER_PARTY,
          );

          // Existing committed game effects are valid recovery input; their actual command path is
          // qualified with the party runtime, rather than duplicated in this persistence fixture.
          await fixture.database
            .update(partyParticipants)
            .set({ activePlayerClaim: false, status: PartyParticipantStatus.LEFT, departedAt: new Date() })
            .where(eq(partyParticipants.id, other.id));
          await fixture.database
            .update(identityTransfers)
            .set({
              committedEffects: [
                { kind: IdentityTransferEffectKind.LEFT_OTHER_PARTY, participantId: other.id, partyId: other.partyId },
              ],
            })
            .where(eq(identityTransfers.id, intentId));
          expect(await fixture.transfers.next(intentId)).toMatchObject({ kind: 'TRANSFER', source: { id: source.id } });
          await fixture.database
            .update(identityTransfers)
            .set({ expiresAt: new Date(0) })
            .where(eq(identityTransfers.id, intentId));
          expect(await fixture.transfers.expire(100)).toBe(1);
          expect(await fixture.transfers.next(intentId)).toBeNull();
          expect(await fixture.transfers.read(authority, intentId)).toMatchObject({
            state: IdentityTransferState.EXPIRED_PARTIAL,
            committedEffects: [{ participantId: other.id }],
          });
          expect(
            await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, source.id)),
          ).toMatchObject([{ userId: guest.user.id, activePlayerClaim: true }]);
          expect(
            await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, other.id)),
          ).toMatchObject([{ status: PartyParticipantStatus.LEFT, activePlayerClaim: false }]);
          expect(
            await fixture.database.select().from(authSessions).where(eq(authSessions.id, guest.session.id)),
          ).toHaveLength(1);
        } finally {
          await fixture.close();
        }
      },
      30_000,
    );
  });
});
