import assert from 'node:assert/strict';
import {
  DatabasePartyStatus,
  parties,
  partyOwnership,
  roundExecutions,
  workerInstances,
} from '@pleey/backend-database/schema';
import { PartyRoundState } from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { PartyTransferKind, PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { NativeWorkerLifecycleFixture } from '../../test-utils/fixtures/integration/native-worker-lifecycle-fixture.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { encodePartyLeaseKey } from '../ownership/party-lease-key.js';
import { DrizzlePartyLifecycleReconciliation } from './drizzle-party-lifecycle-reconciliation.js';

const databaseUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)('DrizzlePartyRecoveryRequests', () => {
  it('pages only unfinished parties with expired authority, without revisiting earlier rows', async () => {
    // Arrange
    const fixture = new NativeWorkerLifecycleFixture();
    // Act + Assert: real SQL is required to exercise predicate grouping and keyset pagination.
    try {
      await fixture.open(databaseUrl);
      const expired = [(await fixture.party()).party, (await fixture.party()).party].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      const ended = (await fixture.party()).party;
      const healthy = (await fixture.party()).party;
      await fixture.party(); // Never allocated: browsing the catalog must not start a room.
      await fixture.database.insert(partyOwnership).values(
        [...expired, ended, healthy].map((party) => ({
          partyId: party.id,
          leaseToken: uuidv7(),
          expiresAt:
            party.id === healthy.id
              ? sql`clock_timestamp() + interval '1 minute'`
              : sql`clock_timestamp() - interval '1 second'`,
        })),
      );
      await fixture.database
        .update(parties)
        .set({ endedAt: new Date(), status: DatabasePartyStatus.ENDED })
        .where(eq(parties.id, ended.id));
      const records = new DrizzlePartyLifecycleReconciliation(fixture.database, fixture.jobs);

      // Act + Assert
      expect(await records.expiredParties(null, 10)).toEqual(expired.map((party) => party.id));
      expect(await records.expiredParties(null, 1)).toEqual([expired[0].id]);
      expect(await records.expiredParties(expired[0].id, 1)).toEqual([expired[1].id]);
      expect(await records.expiredParties(expired[1].id, 1)).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('reconciles an expired owner and destination reservation without duplicating recovery or resuming the interrupted round', async () => {
    // Arrange
    // the database boundary proves real generation changes and reconstruction writes.
    const fixture = new NativeWorkerLifecycleFixture();
    // Act + Assert
    try {
      await fixture.open(databaseUrl);
      const source = await fixture.worker();
      const lostDestination = await fixture.worker();
      const destination = await fixture.worker();
      const { party, round, authority, store } = await fixture.runningParty(source.id);
      expect(await fixture.recoveries.request(fixture.installationId, party.id)).toBeNull();
      await fixture.database
        .update(partyOwnership)
        .set({ expiresAt: sql`clock_timestamp() - interval '1 second'` })
        .where(eq(partyOwnership.partyId, party.id));
      // Act
      // duplicate recovery requests converge on the same operation.
      const operation = await fixture.recoveries.request(fixture.installationId, party.id);
      assert(operation);
      // Reconnecting players must observe an existing recovery even while an unrelated worker changes.
      const { replay, blocked } = await fixture.database.transaction(async (inventory) => {
        await inventory
          .select({ id: workerInstances.id })
          .from(workerInstances)
          .where(eq(workerInstances.id, destination.id))
          .for('update');
        const {
          rows: [connection],
        } = await inventory.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
        const request = fixture.recoveries.request(fixture.installationId, party.id);
        const completed = request.then(() => true);
        await expect.poll(() => Promise.race([completed, fixture.hasConnectionBlockedBy(connection.pid)])).toBe(true);
        return { replay: request, blocked: await fixture.hasConnectionBlockedBy(connection.pid) };
      });
      expect(await replay).toEqual(operation);
      expect(blocked).toBe(false);
      await fixture.transfers.prepare({
        operationId: operation.id,
        workerInstanceId: lostDestination.id,
        workerGeneration: 1,
        roomId: 'lost-prepared-room',
        sourceRoomId: 'lost-source-room',
      });
      const reserved = await fixture.transfers.recover(operation.id);
      expect(await fixture.transfers.recover(operation.id)).toEqual(reserved);
      expect(reserved.kind).toBe(PartyTransferKind.RECOVERY);
      // Lose the reserved destination before it acquired a native lease. This must not reuse its generation.
      await fixture.database
        .update(partyOwnership)
        .set({ expiresAt: sql`clock_timestamp() - interval '1 second'` })
        .where(eq(partyOwnership.partyId, party.id));
      const retry = await fixture.recoveries.request(fixture.installationId, party.id);
      assert(retry);
      expect(retry).toMatchObject({
        id: operation.id,
        state: PartyTransferState.REQUESTED,
        sourceWorkerInstanceId: lostDestination.id,
        sourceGeneration: reserved.destinationGeneration,
      });
      await fixture.transfers.prepare({
        operationId: retry.id,
        workerInstanceId: destination.id,
        workerGeneration: 1,
        roomId: 'current-room',
        sourceRoomId: null,
      });
      const current = await fixture.transfers.recover(retry.id);
      const next = new DrizzlePartyLockStore(fixture.database, destination.id, fixture.workers);
      const leaseToken = uuidv7();
      const granted = await next.acquire(
        encodePartyLeaseKey(party.id, {
          operationId: retry.id,
          roomId: 'current-room',
          generation: current.destinationGeneration ?? 0,
        }),
        leaseToken,
        60000,
      );
      assert(granted.acquired);
      const successor = {
        partyId: party.id,
        workerInstanceId: destination.id,
        leaseToken,
        generation: granted.fencingToken,
      };
      await fixture.reconstruction.execute(successor);
      const [reconstructed] = await fixture.database.select().from(parties).where(eq(parties.id, party.id));
      await fixture.reconstruction.execute(successor);
      await fixture.transfers.activate(retry.id, successor);
      await fixture.transfers.observeSourceSettlement({
        installationId: fixture.installationId,
        operationId: retry.id,
        partyId: party.id,
        workerInstanceId: lostDestination.id,
        sourceGeneration: retry.sourceGeneration,
        settled: true,
      });
      await fixture.transfers.resume(retry.id, successor);
      // Assert
      // all acknowledged history remains, the unclosed round is excluded once, and only the host can continue.
      expect(reconstructed.status).toBe(DatabasePartyStatus.PAUSED);
      expect((await fixture.database.select().from(parties).where(eq(parties.id, party.id)))[0]).toEqual(reconstructed);
      expect(
        (await fixture.database.select().from(roundExecutions).where(eq(roundExecutions.id, round.id)))[0],
      ).toMatchObject({ state: PartyRoundState.INTERRUPTED, scoringExcluded: true });
      expect(await store.renew(party.id, authority.leaseToken, 60000)).toBe(false);
      expect((await fixture.transfers.read(retry.id))?.state).toBe(PartyTransferState.COMPLETED);
    } finally {
      await fixture.close();
    }
  });
});
