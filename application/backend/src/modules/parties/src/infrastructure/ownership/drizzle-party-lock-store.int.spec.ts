import { Locks, LocksEvents, LocksStorage, ManualLockClock } from '@nestjs/locks';
import { parties, partyOwnership } from '@pleey/backend-database/schema';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { DrizzlePartyLockStore } from './drizzle-party-lock-store.js';
import { lockPartyAuthority } from './lock-party-authority.js';
import { NestPartyOwnership } from './nest-party-ownership.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe('DrizzlePartyLockStore', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('checks expiry after a database row-lock wait, rather than at statement start', async () => {
      // Arrange
      // PostgreSQL evaluation order and row locking need a real concurrent transaction.
      const fixture = new NativePartyFixture();
      const locked = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let blocker: Promise<void> | undefined;
      let guarded: Promise<number> | undefined;
      // Act + Assert
      try {
        await fixture.open(serverUrl, 4);
        const { party } = await fixture.party();
        const workerInstanceId = uuidv7();
        const leaseToken = uuidv7();
        const acquired = await new DrizzlePartyLockStore(fixture.database, workerInstanceId).acquire(
          party.id,
          leaseToken,
          500,
        );
        if (!acquired.acquired) throw new Error('Expected party ownership');
        blocker = fixture.database.transaction(async (transaction) => {
          await transaction.select().from(partyOwnership).where(eq(partyOwnership.partyId, party.id)).for('update');
          locked.resolve();
          await release.promise;
        });
        await locked.promise;
        guarded = fixture.database.transaction((transaction) =>
          lockPartyAuthority(transaction, {
            partyId: party.id,
            workerInstanceId,
            leaseToken,
            generation: acquired.fencingToken,
          }),
        );
        void guarded.catch(() => {});
        await vi.waitFor(
          async () => {
            const { rows } = await fixture.database.execute<{ waiting: number }>(sql`
            SELECT count(*)::int AS waiting FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%party_ownership%'`);
            expect(rows[0].waiting).toBeGreaterThan(0);
          },
          { timeout: 2000, interval: 10 },
        );
        await vi.waitFor(
          async () => {
            const { rows } = await fixture.database.execute<{ expired: boolean }>(sql`
            SELECT expires_at <= clock_timestamp() AS expired FROM ${partyOwnership} WHERE party_id = ${party.id}`);
            expect(rows[0].expired).toBe(true);
          },
          { timeout: 2000, interval: 10 },
        );
        release.resolve();
        await expect(guarded).rejects.toThrow();
      } finally {
        release.resolve();
        await Promise.allSettled([blocker, guarded]);
        await fixture.close();
      }
    });

    it('admits one concurrent owner and rejects stale writes, renewals and releases after takeover', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      // Act + Assert
      try {
        await fixture.open(serverUrl);
        const { party } = await fixture.party();
        const worker = uuidv7();
        const store = new DrizzlePartyLockStore(fixture.database, worker);
        const attempts = await Promise.all(
          Array.from({ length: 8 }, async () => {
            const owner = uuidv7();
            return { owner, result: await store.acquire(party.id, owner, 60_000) };
          }),
        );
        const winners = attempts.filter((attempt) => attempt.result.acquired);
        expect(winners).toHaveLength(1);
        const winner = winners[0];
        if (!winner.result.acquired) throw new Error('Expected acquired authority');
        const original = {
          partyId: party.id,
          workerInstanceId: worker,
          generation: winner.result.fencingToken,
          leaseToken: winner.owner,
        };
        await fixture.database.transaction(async (transaction) => {
          await lockPartyAuthority(transaction, original);
          await transaction.update(parties).set({ revision: 1 }).where(eq(parties.id, party.id));
        });
        expect(await store.renew(party.id, winner.owner, 60_000)).toBe(true);
        await fixture.database
          .update(partyOwnership)
          .set({ expiresAt: new Date(0) })
          .where(eq(partyOwnership.partyId, party.id));
        expect(await store.renew(party.id, winner.owner, 60_000)).toBe(false);
        const successorStore = new DrizzlePartyLockStore(fixture.database, uuidv7());
        const successor = await successorStore.acquire(party.id, 'successor', 60_000);
        expect(successor.acquired).toBe(true);
        if (!successor.acquired) throw new Error('Expected successor');
        expect(successor.fencingToken).toBeGreaterThan(original.generation);
        await expect(
          fixture.database.transaction(async (transaction) => {
            await lockPartyAuthority(transaction, original);
            await transaction.update(parties).set({ revision: 2 }).where(eq(parties.id, party.id));
          }),
        ).rejects.toThrow();
        expect(await store.release(party.id, winner.owner)).toBe(false);
        expect(await successorStore.renew(party.id, 'successor', 60_000)).toBe(true);
        expect(
          await fixture.database.select({ revision: parties.revision }).from(parties).where(eq(parties.id, party.id)),
        ).toEqual([{ revision: 1 }]);
        expect(await successorStore.release(party.id, 'successor')).toBe(true);
        const reacquired = await store.acquire(party.id, 'new-acquisition', 60_000);
        expect(reacquired.acquired && reacquired.fencingToken).toBeGreaterThan(successor.fencingToken);
      } finally {
        await fixture.close();
      }
    });

    it('rejects a delayed native grant, checks the local deadline and releases on shutdown', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      const clock = new ManualLockClock();
      const events = new LocksEvents();
      const storage = new LocksStorage();
      const locks = new Locks(storage, events, { clock, ttl: 900, storeTimeout: 2000 });
      const worker = uuidv7();
      let store: DrizzlePartyLockStore;
      const granted = Promise.withResolvers<void>();
      const deliver = Promise.withResolvers<void>();
      let delay = true;
      storage.registerSource({
        acquire: async (...args) => {
          const result = await store.acquire(...args);
          if (delay) {
            granted.resolve();
            await deliver.promise;
          }
          return result;
        },
        renew: (...args) => store.renew(...args),
        release: (...args) => store.release(...args),
      });
      // Act + Assert
      try {
        await fixture.open(serverUrl);
        store = new DrizzlePartyLockStore(fixture.database, worker);
        const { party } = await fixture.party();
        const ownership = new NestPartyOwnership(locks, worker, 900);
        const acquiring = ownership.acquire(party.id);
        await granted.promise;
        await clock.advance(901);
        deliver.resolve();
        expect(await acquiring).toBeNull();
        await vi.waitFor(async () =>
          expect((await fixture.database.select().from(partyOwnership))[0].leaseToken).toBeNull(),
        );
        delay = false;
        const current = await ownership.acquire(party.id);
        expect(current?.held).toBe(true);
        await locks.beforeApplicationShutdown();
        expect(current?.held).toBe(false);
        expect(current?.signal.aborted).toBe(true);
        expect(await ownership.acquire(party.id)).toBeNull();
        expect((await fixture.database.select().from(partyOwnership))[0].leaseToken).toBeNull();
      } finally {
        deliver.resolve();
        await locks.beforeApplicationShutdown();
        events.onApplicationShutdown();
        await fixture.close();
      }
    });
  });
});
