import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  DatabasePartyStatus,
  parties,
  partyOwnership,
  partyParticipants,
  partyTransfers,
  roundExecutions,
  workerInstances,
} from '@pleey/backend-database/schema';
import { PartyConnectionIntent, PartyRole, PartyRuntimePhase, PartySettingsPolicy } from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { HostPartyCommandPolicy } from '../../domain/host/services/host-party-command-policy.js';
import { HostPartyLifecyclePolicy } from '../../domain/host/services/host-party-lifecycle-policy.js';
import type { PartyTransfer } from '../../domain/lifecycle/entities/party-transfer.js';
import { PartyTransferKind, PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { PartyTransferPolicy } from '../../domain/lifecycle/services/party-transfer-policy.js';
import { NativeWorkerLifecycleFixture } from '../../test-utils/fixtures/integration/native-worker-lifecycle-fixture.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { encodePartyLeaseKey } from '../ownership/party-lease-key.js';
import { DrizzlePartyTransferPersistence } from './drizzle-party-transfer-persistence.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe('DrizzlePartyTransferPersistence', () => {
  it.skipIf(!serverUrl)('rejects cutover when the source lease expires behind a party lock', async () => {
    // Arrange: preparation exists, but an aggregate lock delays the actual cutover.
    const fixture = new NativeWorkerLifecycleFixture();
    let moving: Promise<PartyTransfer> | undefined;
    try {
      await fixture.open(serverUrl);
      const source = await fixture.worker();
      const destination = await fixture.worker();
      const { party, authority } = await fixture.runningParty(source.id);
      const operationId = uuidv7();
      await fixture.database.insert(partyTransfers).values({
        id: operationId,
        installationId: fixture.installationId,
        partyId: party.id,
        kind: PartyTransferKind.HANDOVER,
        state: PartyTransferState.PREPARED,
        sourceWorkerInstanceId: source.id,
        sourceGeneration: authority.generation,
        destinationWorkerInstanceId: destination.id,
        destinationWorkerGeneration: destination.generation,
        destinationRoomId: 'prepared-destination',
      });
      await fixture.database.transaction(async (blocking) => {
        await blocking.select().from(parties).where(eq(parties.id, party.id)).for('update');
        const {
          rows: [connection],
        } = await blocking.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
        await fixture.database
          .update(partyOwnership)
          .set({ expiresAt: sql`clock_timestamp() + interval '1 second'` })
          .where(eq(partyOwnership.partyId, party.id));

        // Act: wait for a real blocked cutover, then let its existing lease expire.
        moving = fixture.transfers.cutover(operationId, authority, []);
        void moving.catch(() => undefined);
        await expect.poll(() => fixture.hasConnectionBlockedBy(connection.pid), { timeout: 2000 }).toBe(true);
        await expect.poll(() => fixture.hasExpiredPartyLease(party.id), { timeout: 3000 }).toBe(true);
      });

      // Assert: recovery must resolve lost authority; an expired source cannot claim a safe handover.
      await expect(moving).rejects.toMatchObject({ context: { reason: 'authorityLost' } });
      expect(await fixture.transfers.read(operationId)).toMatchObject({
        state: PartyTransferState.PREPARED,
        destinationGeneration: null,
      });
    } finally {
      await moving?.catch(() => undefined);
      await fixture.close();
    }
  });

  it.skipIf(!serverUrl)(
    'continues a missed handover and reconciles a lost attachment response without granting a second tab control',
    async () => {
      // Arrange: the second destination has no socket or proof from this disconnected player.
      const fixture = new NativeWorkerLifecycleFixture();
      try {
        await fixture.open(serverUrl);
        const current = await fixture.worker();
        const intermediate = await fixture.worker();
        const { party, participant, authority } = await fixture.runningParty(current.id);
        const proof = 'missed-two-handovers-test-proof';
        const previousId = uuidv7();
        const currentId = uuidv7();
        const completed = {
          installationId: fixture.installationId,
          partyId: party.id,
          kind: PartyTransferKind.HANDOVER,
          state: PartyTransferState.COMPLETED,
          terminalAt: new Date(),
          sourceSettled: true,
        };
        await fixture.database.insert(partyTransfers).values([
          {
            ...completed,
            id: previousId,
            sourceWorkerInstanceId: current.id,
            destinationWorkerInstanceId: intermediate.id,
            sourceGeneration: 1,
            destinationGeneration: 2,
            controllers: [
              {
                role: PartyRole.PLAYER,
                participantId: participant.participant.id,
                userId: participant.user.id,
                controllerId: participant.participant.controllerId,
                controllerGeneration: 1,
                proofHash: createHash('sha256').update(proof).digest('hex'),
              },
            ],
          },
          {
            ...completed,
            id: currentId,
            sourceWorkerInstanceId: intermediate.id,
            destinationWorkerInstanceId: current.id,
            sourceGeneration: 2,
            destinationGeneration: 3,
            controllers: [],
          },
        ]);
        await fixture.database
          .update(partyOwnership)
          .set({ generation: 3, transferId: currentId })
          .where(eq(partyOwnership.partyId, party.id));
        const admission = fixture.admission();
        const input = {
          role: PartyRole.PLAYER,
          intent: PartyConnectionIntent.REATTACH,
          commandId: uuidv7(),
          connectionId: 'late-successor-seat',
          reconnectionProof: proof,
          identity: { userId: participant.user.id, sessionId: participant.session.id },
        } as const;
        // Act
        expect(
          (
            await admission.attachBatch([
              {
                authority: { ...authority, generation: 3 },
                input,
                challenge: await admission.inspect(party.id, input),
              },
            ])
          )[0].status,
        ).toBe('fulfilled');
        // Assert: the original grant is consumed against current membership; a second tab cannot reuse it.
        expect(
          (
            await fixture.database
              .select()
              .from(partyParticipants)
              .where(eq(partyParticipants.id, participant.participant.id))
          )[0].controllerId,
        ).toBe(input.connectionId);
        // The admission committed, but its response was lost. The same browser retries its
        // command and original proof with a newly allocated native Colyseus connection.
        const retry = { ...input, connectionId: 'retried-successor-seat' };
        expect(
          (
            await admission.attachBatch([
              {
                authority: { ...authority, generation: 3 },
                input: retry,
                challenge: await admission.inspect(party.id, retry),
              },
            ])
          )[0].status,
        ).toBe('fulfilled');
        expect(
          (
            await fixture.database
              .select()
              .from(partyParticipants)
              .where(eq(partyParticipants.id, participant.participant.id))
          )[0].controllerId,
        ).toBe(retry.connectionId);
        await admission.attachBatch([
          {
            authority: { ...authority, generation: 3 },
            input: { ...input, commandId: uuidv7(), connectionId: 'observer-seat' },
            challenge: await admission.inspect(party.id, input),
          },
        ]);
        expect(
          (
            await fixture.database
              .select()
              .from(partyParticipants)
              .where(eq(partyParticipants.id, participant.participant.id))
          )[0].controllerId,
        ).toBe(retry.connectionId);
      } finally {
        await fixture.close();
      }
    },
  );
  it.skipIf(!serverUrl)(
    'settles a party that ends after preparation without reserving or activating a successor',
    async () => {
      // Arrange: the final party write races with a previously accepted handover.
      const fixture = new NativeWorkerLifecycleFixture();
      try {
        await fixture.open(serverUrl);
        const source = await fixture.worker();
        const destination = await fixture.worker();
        const { party, authority, store } = await fixture.runningParty(source.id);
        const request = fixture.factory.request({
          operationId: uuidv7(),
          installationId: fixture.installationId,
          workerInstanceId: source.id,
          platformReference: source.platformReference,
        });
        await fixture.drains.begin(request, fixture.inventory(source.id, destination.id));
        const [transfer] = await fixture.database.select().from(partyTransfers);
        await fixture.transfers.prepare({
          operationId: transfer.id,
          workerInstanceId: destination.id,
          workerGeneration: 1,
          sourceRoomId: 'finishing-source',
          roomId: 'unused-destination',
        });
        await fixture.database
          .update(parties)
          .set({
            status: DatabasePartyStatus.ENDED,
            phase: PartyRuntimePhase.ENDED,
            endedAt: new Date(),
          })
          .where(eq(parties.id, party.id));

        // Act + Assert: cutover itself rechecks completion under its normal transaction.
        const result = await fixture.transfers.cutover(transfer.id, authority, []);
        expect(result).toMatchObject({ state: PartyTransferState.FINISHING, destinationGeneration: null });
        expect(await fixture.transfers.cutover(transfer.id, authority, [])).toEqual(result);
        const [ownership] = await fixture.database
          .select()
          .from(partyOwnership)
          .where(eq(partyOwnership.partyId, party.id));
        expect(ownership).toMatchObject({
          workerInstanceId: source.id,
          generation: authority.generation,
          transferId: null,
        });
        expect(await fixture.transfers.mayDiscardPreparation(transfer.id, destination.id, 'unused-destination')).toBe(
          true,
        );
        await store.release(party.id, authority.leaseToken);
        expect(
          await fixture.transfers.observeSourceSettlement({
            operationId: transfer.id,
            installationId: fixture.installationId,
            partyId: party.id,
            workerInstanceId: source.id,
            sourceGeneration: authority.generation,
            settled: true,
          }),
        ).toMatchObject({ state: PartyTransferState.COMPLETED, destinationGeneration: null });
      } finally {
        await fixture.close();
      }
    },
  );

  it.skipIf(!serverUrl)(
    'reserves one successor, fences old ownership and preserves frozen time across retried cutover and activation',
    async () => {
      // Arrange
      const fixture = new NativeWorkerLifecycleFixture();
      try {
        await fixture.open(serverUrl);
        const source = await fixture.worker();
        const destination = await fixture.worker();
        const unrelated = await fixture.worker();
        const { party, round, participant, authority, store } = await fixture.runningParty(source.id);
        const policy = new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy()));
        const transfers = new DrizzlePartyTransferPersistence(
          fixture.database,
          policy,
          fixture.mapper,
          new PartySettingsPolicy(),
          60_000,
          30_000,
        );
        const removal = fixture.factory.request({
          operationId: uuidv7(),
          installationId: fixture.installationId,
          workerInstanceId: source.id,
          platformReference: source.platformReference,
        });
        await fixture.drains.begin(removal, fixture.inventory(source.id, destination.id));
        const [operation] = await fixture.database.select().from(partyTransfers);
        const prepare = {
          operationId: operation.id,
          workerInstanceId: destination.id,
          workerGeneration: 1,
          sourceRoomId: 'old-room',
          roomId: 'prepared-room',
        };
        // Act + Assert
        await expect(transfers.prepare({ ...prepare, workerInstanceId: source.id })).rejects.toThrow();
        await fixture.drains.begin(
          fixture.factory.request({
            operationId: uuidv7(),
            installationId: fixture.installationId,
            workerInstanceId: destination.id,
            platformReference: destination.platformReference,
          }),
          fixture.inventory(destination.id, unrelated.id),
        );
        // A deferred second drain remains a placement candidate until its drain actually starts.
        await transfers.prepare(prepare);
        expect((await transfers.prepare(prepare)).state).toBe(PartyTransferState.PREPARED);

        const { party: another } = await fixture.party();
        expect(
          await new DrizzlePartyLockStore(fixture.database, source.id, fixture.workers).acquire(
            another.id,
            uuidv7(),
            60_000,
          ),
        ).toEqual({ acquired: false });
        const proof = 'synthetic-native-room-reconnection-token';
        const cutover = await transfers.cutover(operation.id, authority, [
          {
            role: PartyRole.PLAYER,
            participantId: participant.participant.id,
            userId: participant.user.id,
            controllerId: participant.participant.controllerId,
            controllerGeneration: 1,
            proofHash: createHash('sha256').update(proof).digest('hex'),
          },
        ]);
        expect(await transfers.cutover(operation.id, authority, [])).toEqual(cutover);
        const [frozen] = await fixture.database.select().from(roundExecutions).where(eq(roundExecutions.id, round.id));
        expect(frozen.closesAt).toBeNull();
        expect(frozen.remainingMs).toBeGreaterThan(0);
        expect(frozen.remainingMs).toBeLessThanOrEqual(60_000);
        expect(await store.renew(party.id, authority.leaseToken, 60_000)).toBe(false);
        await expect(
          fixture.database.transaction((transaction) => lockPartyAuthority(transaction, authority)),
        ).rejects.toThrow();
        expect(
          await new DrizzlePartyLockStore(fixture.database, unrelated.id, fixture.workers).acquire(
            party.id,
            uuidv7(),
            60_000,
          ),
        ).toEqual({ acquired: false });
        const next = new DrizzlePartyLockStore(fixture.database, destination.id, fixture.workers);
        const leaseToken = uuidv7();
        expect(await next.acquire(party.id, leaseToken, 60_000)).toEqual({ acquired: false });
        expect(
          await next.acquire(
            encodePartyLeaseKey(party.id, {
              operationId: operation.id,
              roomId: 'stale-preparation',
              generation: cutover.destinationGeneration ?? 0,
            }),
            leaseToken,
            60_000,
          ),
        ).toEqual({ acquired: false });
        const granted = await next.acquire(
          encodePartyLeaseKey(party.id, {
            operationId: operation.id,
            roomId: prepare.roomId,
            generation: cutover.destinationGeneration ?? 0,
          }),
          leaseToken,
          60_000,
        );
        expect(granted.acquired).toBe(true);
        if (!granted.acquired) throw new Error('EXPECTED_RESERVED_DESTINATION');
        expect(granted.fencingToken).toBe(cutover.destinationGeneration);
        const successor = {
          partyId: party.id,
          workerInstanceId: destination.id,
          leaseToken,
          generation: granted.fencingToken,
        };
        const active = await transfers.activate(operation.id, successor);
        expect(await transfers.activate(operation.id, successor)).toEqual(active);
        await transfers.observeSourceSettlement({
          installationId: fixture.installationId,
          operationId: operation.id,
          partyId: party.id,
          workerInstanceId: source.id,
          sourceGeneration: authority.generation,
          settled: true,
        });
        await fixture.drains.cancel(removal);
        expect((await transfers.read(operation.id))?.state).toBe(PartyTransferState.ACTIVE);
        expect((await transfers.resume(operation.id, successor)).state).toBe(PartyTransferState.ACTIVE);
        expect((await fixture.database.select().from(parties).where(eq(parties.id, party.id)))[0].status).toBe(
          DatabasePartyStatus.PAUSED,
        );
        const admission = fixture.admission();
        const input = {
          role: PartyRole.PLAYER,
          intent: PartyConnectionIntent.REATTACH,
          commandId: uuidv7(),
          connectionId: 'successor-seat',
          reconnectionProof: proof,
          identity: { userId: participant.user.id, sessionId: participant.session.id },
        } as const;
        const [attachment] = await admission.attachBatch([
          { authority: successor, input, challenge: await admission.inspect(party.id, input) },
        ]);
        assert(attachment.status === 'fulfilled');
        const { actor } = attachment.value;
        expect(
          (
            await fixture.database
              .select()
              .from(partyParticipants)
              .where(eq(partyParticipants.id, participant.participant.id))
          )[0].controllerId,
        ).toBe(input.connectionId);
        // A slow inventory update for another worker must not block an admitted
        // controller or the current party's resume barrier.
        const rejected = await fixture.readiness.confirm(successor, [
          { operationId: operation.id, actor: { ...actor, sessionId: uuidv7() } },
          { operationId: operation.id, actor: { ...actor, controllerId: 'stale-controller' } },
        ]);
        expect(rejected.map((result) => result.status)).toEqual(['rejected', 'rejected']);
        expect((await transfers.read(operation.id))?.controllers.some((controller) => controller.ready)).toBe(false);
        await fixture.database.transaction(async (inventory) => {
          await inventory
            .select({ id: workerInstances.id })
            .from(workerInstances)
            .where(eq(workerInstances.id, unrelated.id))
            .for('update');
          const readiness = await fixture.readiness.confirm(successor, [
            { operationId: operation.id, actor },
            { operationId: uuidv7(), actor },
          ]);
          expect(readiness.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
          expect((await transfers.resume(operation.id, successor)).state).toBe(PartyTransferState.COMPLETED);
        });
        const [resumed] = await fixture.database.select().from(roundExecutions).where(eq(roundExecutions.id, round.id));
        assert(resumed.closesAt && resumed.openedAt);
        expect(resumed.closesAt.getTime() - resumed.openedAt.getTime()).toBe(frozen.remainingMs);
        expect((await transfers.resume(operation.id, successor)).state).toBe(PartyTransferState.COMPLETED);
        expect(
          (await fixture.database.select().from(roundExecutions).where(eq(roundExecutions.id, round.id)))[0],
        ).toEqual(resumed);
      } finally {
        await fixture.close();
      }
    },
  );
});
