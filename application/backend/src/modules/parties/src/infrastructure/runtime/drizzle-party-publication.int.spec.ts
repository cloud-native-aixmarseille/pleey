import assert from 'node:assert/strict';
import { authSessions, partyOwnership, partyParticipants } from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { PartyParticipantStatus, PartyRole } from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import type { PartyCommandActor } from '../../domain/shared/entities/party-command-actor.js';
import { PartyCommandPolicy } from '../../domain/shared/services/party-command-policy.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { DrizzlePartyPublication } from './drizzle-party-publication.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

async function setup(fixture: NativePartyFixture) {
  const { party, host } = await fixture.party();
  assert(party.hostControllerId);
  const player = await fixture.participant(party.id);
  const workerInstanceId = uuidv7();
  const leaseToken = uuidv7();
  const store = new DrizzlePartyLockStore(fixture.database, workerInstanceId);
  const acquired = await store.acquire(party.id, leaseToken, 60_000);
  if (!acquired.acquired) throw new Error('Expected party ownership');
  const authority = { partyId: party.id, workerInstanceId, leaseToken, generation: acquired.fencingToken };
  const hostActor: PartyCommandActor = {
    role: PartyRole.HOST,
    userId: host.user.id,
    sessionId: host.session.id,
    controllerId: party.hostControllerId,
    controllerGeneration: party.hostControllerGeneration,
  };
  const playerActor: PartyCommandActor = {
    role: PartyRole.PLAYER,
    userId: player.user.id,
    sessionId: player.session.id,
    participantId: player.participant.id,
    controllerId: player.participant.controllerId,
    controllerGeneration: player.participant.controllerGeneration,
  };
  return {
    authority,
    hostActor,
    playerActor,
    player,
    publication: new DrizzlePartyPublication(fixture.database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
  };
}

describe('DrizzlePartyPublication', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('requires current membership, controller, session and ownership at enqueue', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      // Act + Assert
      try {
        await fixture.open(serverUrl);
        const { authority, hostActor, playerActor, player, publication } = await setup(fixture);
        const actors = [hostActor, playerActor];
        const visible = async () => {
          let result: ReadonlyMap<PartyCommandActor, { canControl: boolean }> | undefined;
          await publication.publish(authority, actors, (authorized) => {
            result = authorized;
          });
          return result;
        };
        expect(await visible()).toEqual(
          new Map(
            actors.map((actor) => [actor, { canControl: true, controllerGeneration: actor.controllerGeneration }]),
          ),
        );
        await fixture.database
          .update(partyParticipants)
          .set({ controllerGeneration: 2 })
          .where(eq(partyParticipants.id, player.participant.id));
        expect((await visible())?.get(playerActor)).toMatchObject({ canControl: false });
        actors[1] = { ...playerActor, controllerGeneration: 2 };
        expect(await visible()).toEqual(
          new Map(
            actors.map((actor) => [actor, { canControl: true, controllerGeneration: actor.controllerGeneration }]),
          ),
        );
        await fixture.database
          .update(partyParticipants)
          .set({ status: PartyParticipantStatus.KICKED, activePlayerClaim: false })
          .where(eq(partyParticipants.id, player.participant.id));
        expect(await visible()).toEqual(
          new Map([[hostActor, { canControl: true, controllerGeneration: hostActor.controllerGeneration }]]),
        );
        await fixture.database
          .update(partyParticipants)
          .set({ status: PartyParticipantStatus.ADMITTED, activePlayerClaim: true })
          .where(eq(partyParticipants.id, player.participant.id));
        await fixture.authentication.api.signOut({ headers: player.headers });
        expect(await visible()).toEqual(
          new Map([[hostActor, { canControl: true, controllerGeneration: hostActor.controllerGeneration }]]),
        );
        await fixture.database
          .update(authSessions)
          .set({ expiresAt: new Date(0) })
          .where(eq(authSessions.id, hostActor.sessionId));
        expect(await visible()).toEqual(new Map());
        await fixture.database
          .update(partyOwnership)
          .set({ expiresAt: new Date(0) })
          .where(eq(partyOwnership.partyId, authority.partyId));
        const enqueue = vi.fn();
        await expect(publication.publish(authority, actors, enqueue)).rejects.toThrow();
        expect(enqueue).not.toHaveBeenCalled();
      } finally {
        await fixture.close();
      }
    });
  });

  it.skipIf(!serverUrl)(
    'orders a blocked publication before concurrent native sign-out without a check/enqueue gap',
    async () => {
      const fixture = new NativePartyFixture();
      const release = Promise.withResolvers<void>();
      const locked = Promise.withResolvers<void>();
      let blocker: Promise<void> | undefined;
      let publishing: Promise<void> | undefined;
      let signingOut: Promise<unknown> | undefined;
      // Act + Assert
      try {
        await fixture.open(serverUrl, 4);
        const { authority, playerActor, player, publication } = await setup(fixture);
        // Model a renewal that took the lock before the old deadline but commits
        // after it. The snapshot visible to publication still has the old deadline.
        await fixture.database
          .update(partyOwnership)
          .set({ expiresAt: new Date(0) })
          .where(eq(partyOwnership.partyId, authority.partyId));
        blocker = fixture.database.transaction(async (transaction) => {
          await transaction
            .update(partyOwnership)
            .set({ expiresAt: sql`clock_timestamp() + interval '1 minute'` })
            .where(eq(partyOwnership.partyId, authority.partyId));
          locked.resolve();
          await release.promise;
        });
        await locked.promise;
        const events: string[] = [];
        publishing = publication.publish(authority, [playerActor], (authorized) => {
          expect(authorized.has(playerActor)).toBe(true);
          events.push('publication');
        });
        // Observe real PostgreSQL lock waits rather than rely on a scheduling delay.
        const waitsFor = async (table: string) => {
          await vi.waitFor(
            async () => {
              const { rows } = await fixture.database.execute<{ total: number }>(sql`
          SELECT count(*)::int AS total FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE ${`%${table}%`}`);
              expect(rows[0].total).toBeGreaterThan(0);
            },
            { timeout: 2000, interval: 10 },
          );
        };
        await waitsFor('party_ownership');
        signingOut = fixture.authentication.api.signOut({ headers: player.headers }).then(() => {
          events.push('revocation');
        });
        await waitsFor('"users"');
        release.resolve();
        await Promise.all([blocker, publishing, signingOut]);
        expect(events).toEqual(['publication', 'revocation']);
        await publication.publish(authority, [playerActor], (authorized) => {
          expect(authorized.size).toBe(0);
        });
      } finally {
        release.resolve();
        await Promise.allSettled([blocker, publishing, signingOut]);
        await fixture.close();
      }
    },
  );
});
