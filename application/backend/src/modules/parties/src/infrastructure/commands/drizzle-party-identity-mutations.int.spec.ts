import assert from 'node:assert/strict';
import { identityTransfers, partyParticipants, scores, users } from '@pleey/backend-database/schema';
import { IdentityParticipationPolicy, IdentityTransferPolicy } from '@pleey/backend-identity/domain';
import { IdentityParticipationTransaction } from '@pleey/backend-identity/persistence';
import { IdentityMaintenanceFixture } from '@pleey/backend-identity/testing';
import { DrizzleGuestParticipationRetirement } from '@pleey/backend-parties/persistence';
import { IdentityTransferChoice, IdentityTransferEffectKind, IdentityTransferState } from '@pleey/domain/identity';
import { PartyParticipantStatus } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { PartyDepartureReason } from '../../domain/player/party-departure-reason.js';
import { PartyIdentityMutationPolicy } from '../../domain/player/services/party-identity-mutation-policy.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { DrizzlePartyIdentityMutations } from './drizzle-party-identity-mutations.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
async function own(fixture: IdentityMaintenanceFixture, partyId: string) {
  const workerInstanceId = uuidv7();
  const leaseToken = uuidv7();
  const acquired = await new DrizzlePartyLockStore(fixture.database, workerInstanceId).acquire(
    partyId,
    leaseToken,
    60_000,
  );
  if (!acquired.acquired) throw new Error('Expected party ownership');
  return { partyId, workerInstanceId, leaseToken, generation: acquired.fencingToken };
}

describe('DrizzlePartyIdentityMutations', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('retires expired live guest authority while retaining participant and score history', async () => {
      // Arrange
      const fixture = new IdentityMaintenanceFixture();
      // Act + Assert
      try {
        const auth = await fixture.open(serverUrl);
        fixture.configureRetirement(new DrizzleGuestParticipationRetirement(new PartyIdentityMutationPolicy()));
        const response = await auth.api.signInAnonymous({ asResponse: true });
        const guestHeaders = fixture.headers(response);
        const guest = await auth.api.getSession({ headers: guestHeaders });
        if (!guest) throw new Error('Expected guest session');
        const participant = await fixture.participation(guest.user.id, null);
        await fixture.database
          .insert(scores)
          .values({ partyId: participant.partyId, participantId: participant.id, points: 400 });
        await fixture.age(guest.user.id);
        await fixture.expireSessions(guest.user.id);
        expect(await fixture.retirement.acceptCandidates(100)).toBe(1);
        const { identityRetirements } = await import('@pleey/backend-database/schema');
        const [operation] = await fixture.database.select().from(identityRetirements);
        const pendingOperations = await fixture.retirement.pending(operation);
        assert(pendingOperations);
        const [pending] = pendingOperations;
        const authority = await own(fixture, participant.partyId);
        const mutations = new DrizzlePartyIdentityMutations(
          fixture.database,
          new PartyIdentityMutationPolicy(),
          new IdentityParticipationTransaction(new IdentityParticipationPolicy(new IdentityTransferPolicy())),
        );
        await expect(
          mutations.expire({ ...authority, generation: authority.generation + 1 }, pending),
        ).rejects.toThrow();
        await mutations.expire(authority, pending);
        await mutations.expire(authority, pending);
        await fixture.retirement.finish(operation);
        expect(await fixture.database.select().from(users).where(eq(users.id, guest.user.id))).toEqual([]);
        expect(
          await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, participant.id)),
        ).toMatchObject([
          {
            id: participant.id,
            userId: null,
            status: PartyParticipantStatus.LEFT,
            departureReason: PartyDepartureReason.IDENTITY_EXPIRED,
            activePlayerClaim: false,
            controllerId: null,
          },
        ]);
        expect(await fixture.database.select().from(scores)).toMatchObject([
          { participantId: participant.id, points: 400 },
        ]);
        expect(await auth.api.getSession({ headers: guestHeaders })).toBeNull();
        await mutations.expire(authority, pending);
      } finally {
        await fixture.close();
      }
    });

    it('requires current consent, retains a committed Leave on expiry, and transfers without merging scores', async () => {
      // Arrange
      const fixture = new IdentityMaintenanceFixture();
      // Act + Assert
      try {
        const auth = await fixture.open(serverUrl);
        fixture.configureRetirement(new DrizzleGuestParticipationRetirement(new PartyIdentityMutationPolicy()));
        const guestResponse = await auth.api.signInAnonymous({ asResponse: true });
        const guest = await auth.api.getSession({ headers: fixture.headers(guestResponse) });
        const accountResponse = await auth.api.signUpEmail({
          body: { name: 'Participant', email: 'participant@example.test', password: 'Synthetic-native-password' },
          asResponse: true,
        });
        const account = await auth.api.getSession({ headers: fixture.headers(accountResponse) });
        if (!guest || !account) throw new Error('Expected native sessions');
        const source = await fixture.participation(guest.user.id, null);
        const target = await fixture.participation(account.user.id, null);
        await fixture.database.insert(scores).values([
          { partyId: source.partyId, participantId: source.id, points: 400 },
          { partyId: target.partyId, participantId: target.id, points: 800 },
        ]);
        const sourceIdentity = { userId: guest.user.id, sessionId: guest.session.id };
        const targetIdentity = { userId: account.user.id, sessionId: account.session.id };
        const intentId = uuidv7();
        await fixture.transfers.prepare(sourceIdentity, intentId);
        await fixture.transfers.verify({ intentId, source: sourceIdentity, target: targetIdentity });
        expect(await fixture.transfers.next(intentId)).toBeNull();
        let view = await fixture.transfers.read(sourceIdentity, intentId);
        await fixture.transfers.decide(
          sourceIdentity,
          intentId,
          view.generation,
          IdentityTransferChoice.LEAVE_OTHER_PARTY,
        );
        const stale = await fixture.transfers.next(intentId);
        assert(stale);
        const mutations = new DrizzlePartyIdentityMutations(
          fixture.database,
          new PartyIdentityMutationPolicy(),
          new IdentityParticipationTransaction(new IdentityParticipationPolicy(new IdentityTransferPolicy())),
        );
        const targetAuthority = await own(fixture, target.partyId);
        await fixture.database
          .update(partyParticipants)
          .set({ controllerGeneration: target.controllerGeneration + 1 })
          .where(eq(partyParticipants.id, target.id));
        await expect(mutations.transfer(targetAuthority, stale)).rejects.toThrow();
        expect(await fixture.transfers.next(intentId)).toBeNull();
        view = await fixture.transfers.read(sourceIdentity, intentId);
        await fixture.transfers.decide(
          sourceIdentity,
          intentId,
          view.generation,
          IdentityTransferChoice.LEAVE_OTHER_PARTY,
        );
        const leave = await fixture.transfers.next(intentId);
        assert(leave);
        await mutations.transfer(targetAuthority, leave);
        await mutations.transfer(targetAuthority, leave);
        await fixture.database
          .update(identityTransfers)
          .set({ expiresAt: new Date(0) })
          .where(eq(identityTransfers.id, intentId));
        expect(await fixture.transfers.expire(100)).toBe(1);
        expect(await fixture.transfers.read(sourceIdentity, intentId)).toMatchObject({
          state: IdentityTransferState.EXPIRED_PARTIAL,
          committedEffects: [
            { kind: IdentityTransferEffectKind.LEFT_OTHER_PARTY, participantId: target.id, partyId: target.partyId },
          ],
        });
        expect(
          (await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, source.id)))[0]
            .userId,
        ).toBe(guest.user.id);
        expect(
          (await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, target.id)))[0]
            .status,
        ).toBe(PartyParticipantStatus.LEFT);

        const retryIntent = uuidv7();
        await fixture.transfers.prepare(sourceIdentity, retryIntent);
        await fixture.transfers.verify({ intentId: retryIntent, source: sourceIdentity, target: targetIdentity });
        const transfer = await fixture.transfers.next(retryIntent);
        assert(transfer);
        const sourceAuthority = await own(fixture, source.partyId);
        await mutations.transfer(sourceAuthority, transfer);
        await mutations.transfer(sourceAuthority, transfer);
        expect(await fixture.transfers.next(retryIntent)).toBeNull();
        expect(await fixture.transfers.read(sourceIdentity, retryIntent)).toMatchObject({
          state: IdentityTransferState.COMPLETED,
        });
        expect(
          (await fixture.database.select().from(partyParticipants).where(eq(partyParticipants.id, source.id)))[0],
        ).toMatchObject({ userId: account.user.id, id: source.id, activePlayerClaim: true, controllerId: null });
        expect(await fixture.database.select().from(scores).orderBy(scores.points)).toMatchObject([
          { participantId: source.id, points: 400 },
          { participantId: target.id, points: 800 },
        ]);
      } finally {
        await fixture.close();
      }
    });
  });
});
