import assert from 'node:assert/strict';
import type { Room } from '@colyseus/sdk';
import { parties, partyTransfers } from '@pleey/backend-database/schema';
import { identityJobQueues } from '@pleey/backend-identity/infrastructure';
import { HostPartyCommandPolicy, HostPartyLifecyclePolicy, PartyTransferPolicy } from '@pleey/backend-parties/domain';
import {
  DrizzlePartyTransferPersistence,
  LifecycleRecordMapper,
  partyRuntimeQueue,
} from '@pleey/backend-parties/infrastructure';
import type { PartySourceSettlement, WorkerSettlement } from '@pleey/backend-parties/lifecycle';
import {
  CoordinationOperationKind,
  PartyTransferState,
  WorkerControlAction,
  WorkerDrainState,
} from '@pleey/backend-parties/lifecycle';
import { NativeWorkerLifecycleFixture } from '@pleey/backend-parties/testing';
import {
  DEFAULT_PARTY_SETTINGS,
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  PartyHostAction,
  PartyLifecycleMessage,
  PartyRoundState,
  PartySettingsPolicy,
  PartyStatus,
} from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import type { PartyRoomState } from '../state/party-room-state.js';
import { waitForPartyState } from '../test-utils/fixtures/integration/authoritative-party.fixture.js';
import { DistributedRealtimeProcess } from '../test-utils/fixtures/integration/distributed-realtime-process.js';

const databaseUrl = process.env.PLEEY_TEST_DATABASE_URL;
const valkeyUrl = process.env.PLEEY_TEST_VALKEY_URL;
const temporalAddress = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;

describe.skipIf(!databaseUrl || !valkeyUrl || !temporalAddress)('Distributed party handover', () => {
  it('moves native execution across processes and preserves controller grants, answer receipts and the finite resume barrier', async () => {
    // Arrange
    // real process/Colyseus/Valkey/PostgreSQL boundaries; activity invocation is controlled here.
    assert(databaseUrl && valkeyUrl && temporalAddress);
    const fixture = new NativeWorkerLifecycleFixture();
    const source = new DistributedRealtimeProcess();
    const destination = new DistributedRealtimeProcess();
    const clients: Room<unknown, PartyRoomState>[] = [];
    // Act + Assert
    try {
      await fixture.open(databaseUrl);
      for (const queue of [...identityJobQueues, partyRuntimeQueue])
        await fixture.jobs.createQueue(queue.name, queue.options);
      const {
        rows: [database],
      } = await fixture.database.execute<{ name: string }>(sql`SELECT current_database() AS name`);
      const uri = new URL(databaseUrl);
      uri.pathname = `/${database.name}`;
      const hostIdentity = await fixture.user('registered');
      const { party } = await fixture.party(hostIdentity, false);
      const quiz = await fixture.quiz(party.gameId, party.id);
      await fixture.database
        .update(parties)
        .set({
          settings: { ...DEFAULT_PARTY_SETTINGS, questionReadingTimeSeconds: 0 },
        })
        .where(eq(parties.id, party.id));
      const firstIdentity = await fixture.user(true);
      const secondIdentity = await fixture.user(true);
      const initial = await source.start(uri.toString(), valkeyUrl, temporalAddress, { maximumConnections: 4 });
      const join = { protocolVersion: PARTY_PROTOCOL_VERSION, partyId: party.id };
      const host = await source.client(hostIdentity.headers).joinOrCreate<PartyRoomState>('party', {
        ...join,
        intent: PartyConnectionIntent.REATTACH,
        commandId: uuidv7(),
      });
      const first = await source.client(firstIdentity.headers).joinOrCreate<PartyRoomState>('party', {
        ...join,
        intent: PartyConnectionIntent.JOIN,
        commandId: uuidv7(),
        displayName: 'First',
      });
      const second = await source.client(secondIdentity.headers).joinOrCreate<PartyRoomState>('party', {
        ...join,
        intent: PartyConnectionIntent.JOIN,
        commandId: uuidv7(),
        displayName: 'Second',
      });
      clients.push(host, first, second);
      for (const client of clients) client.reconnection.enabled = false;
      await waitForPartyState(host, (state) => Boolean(state.common?.partyId));
      const lateIdentity = await fixture.user(true);
      const late = await source.client(lateIdentity.headers).joinOrCreate<PartyRoomState>('party', {
        ...join,
        intent: PartyConnectionIntent.JOIN,
        commandId: uuidv7(),
        displayName: 'Late',
      });
      clients.push(late);
      late.reconnection.enabled = false;
      await expect(
        source
          .client(hostIdentity.headers)
          .joinOrCreate<PartyRoomState>('party', {
            ...join,
            intent: PartyConnectionIntent.REATTACH,
            commandId: uuidv7(),
          })
          .then((unexpected) => {
            clients.push(unexpected);
            return unexpected;
          }),
      ).rejects.toMatchObject({ code: 503 });
      await host.request(PartyCommandKind.HOST, {
        commandId: uuidv7(),
        action: PartyHostAction.START,
        roundExecutionId: null,
      });
      await waitForPartyState(first, (state) => state.common?.roundState === PartyRoundState.OPEN);
      const answer = {
        commandId: uuidv7(),
        roundExecutionId: first.state.common.roundExecutionId,
        selectedActionId: quiz.answers[0].id,
      };
      const receipt = await first.request(PartyCommandKind.ANSWER, answer);
      const next = await destination.start(uri.toString(), valkeyUrl, temporalAddress, {
        maximumParties: 1,
        maximumConnections: 4,
      });
      const sourceObservation = await source.inspect();
      assert(initial.worker);
      const request = {
        operationId: uuidv7(),
        installationId: initial.installationId,
        workerInstanceId: initial.workerInstanceId,
        expectedGeneration: initial.worker.generation,
        platformReference: initial.worker.platformReference,
      };
      const inventory = {
        complete: true,
        observedAtMs: Date.now(),
        workers: [sourceObservation, next].map((observation) => {
          assert(observation.worker);
          return {
            workerInstanceId: observation.workerInstanceId,
            generation: observation.worker.generation,
            ...observation.statistics,
          };
        }),
      };
      await fixture.drains.begin(request, inventory);
      const [transfer] = await fixture.database
        .select()
        .from(partyTransfers)
        .where(eq(partyTransfers.drainId, request.operationId));
      const operation = {
        version: 1 as const,
        kind: CoordinationOperationKind.TRANSFER,
        installationId: initial.installationId,
        operationId: transfer.id,
      };
      const proofs = [first.reconnectionToken, second.reconnectionToken, late.reconnectionToken];

      // Act + Assert
      expect((await destination.advance(operation)).state).toBe(PartyTransferState.PREPARED);
      const prepared = await destination.inspect();
      expect(prepared.statistics.rooms).toHaveLength(prepared.statistics.parties);
      expect(prepared.statistics.connections).toBe(4);
      const { party: extra } = await fixture.party(hostIdentity, false);
      await expect(
        destination.client(hostIdentity.headers).joinOrCreate<PartyRoomState>('party', {
          ...join,
          partyId: extra.id,
          intent: PartyConnectionIntent.REATTACH,
          commandId: uuidv7(),
        }),
      ).rejects.toMatchObject({ code: 503 });
      // Activation follows the committed fence before source cleanup or another workflow turn.
      expect((await destination.advance(operation)).state).toBe(PartyTransferState.ACTIVE);
      expect((await destination.inspect()).statistics.connections).toBe(4);
      await expect(first.request(PartyCommandKind.ANSWER, { ...answer, commandId: uuidv7() })).rejects.toBeDefined();
      const sourceSettlement = await source.control({
        action: WorkerControlAction.SETTLE_PARTY,
        installationId: request.installationId,
        workerInstanceId: request.workerInstanceId,
        partyId: party.id,
        operationId: operation.operationId,
        sourceGeneration: transfer.sourceGeneration,
      });
      const transfers = new DrizzlePartyTransferPersistence(
        fixture.database,
        new PartyTransferPolicy(new HostPartyCommandPolicy(new HostPartyLifecyclePolicy())),
        new LifecycleRecordMapper(),
        new PartySettingsPolicy(),
        10000,
        10000,
      );
      await transfers.observeSourceSettlement(sourceSettlement as PartySourceSettlement);
      expect((await destination.advance(operation)).state).toBe(PartyTransferState.ACTIVE);
      const settled = await source.control({
        action: WorkerControlAction.SETTLEMENT,
        installationId: request.installationId,
        workerInstanceId: request.workerInstanceId,
        generation: request.expectedGeneration,
        operationId: request.operationId,
      });
      expect(settled).toMatchObject({ residentRooms: 0, ownedParties: 0 });

      const reattached = [];
      for (const [index, identity] of [firstIdentity, secondIdentity, lateIdentity].entries()) {
        const client = await destination.client(identity.headers).joinOrCreate<PartyRoomState>('party', {
          ...join,
          intent: PartyConnectionIntent.REATTACH,
          commandId: uuidv7(),
          reconnectionProof: proofs[index],
        });
        clients.push(client);
        reattached.push(client);
        client.reconnection.enabled = false;
        await waitForPartyState(client, (state) => state.connections?.get(client.sessionId)?.canControl === true);
        expect(client.state.common.status).toBe(PartyStatus.PAUSED);
        const controller = client.state.connections.get(client.sessionId);
        assert(controller);
        await client.request(PartyLifecycleMessage.READY, {
          operationId: operation.operationId,
          controllerGeneration: controller.controllerGeneration,
        });
      }
      expect(await reattached[0].request(PartyCommandKind.ANSWER, answer)).toEqual(receipt);
      expect((await destination.advance(operation)).state).toBe(PartyTransferState.COMPLETED);
      await waitForPartyState(reattached[0], (state) => state.common.status === PartyStatus.ACTIVE);
      expect(reattached[0].state.common.roundExecutionId).toBe(answer.roundExecutionId);
      const observations = await Promise.all([source.inspect(), destination.inspect()]);
      expect(
        (
          await fixture.drains.reconcile(
            request,
            {
              complete: true,
              observedAtMs: Date.now(),
              workers: observations.map((observation) => {
                assert(observation.worker);
                return {
                  workerInstanceId: observation.workerInstanceId,
                  generation: observation.worker.generation,
                  ...observation.statistics,
                };
              }),
            },
            settled as WorkerSettlement,
          )
        ).state,
      ).toBe(WorkerDrainState.COMPLETED);

      // Reusing the original process supplies another real destination; no room is reconstructed by the test.
      await fixture.drains.cancel(request);
      await source.control({
        action: WorkerControlAction.RECONCILE,
        installationId: request.installationId,
        workerInstanceId: request.workerInstanceId,
      });
      const current = await destination.inspect();
      assert(current.worker);
      const secondRequest = {
        operationId: uuidv7(),
        installationId: current.installationId,
        workerInstanceId: current.workerInstanceId,
        expectedGeneration: current.worker.generation,
        platformReference: current.worker.platformReference,
      };
      const nextFleet = await Promise.all([source.inspect(), destination.inspect()]);
      await fixture.drains.begin(secondRequest, {
        complete: true,
        observedAtMs: Date.now(),
        workers: nextFleet.map((observation) => {
          assert(observation.worker);
          return {
            workerInstanceId: observation.workerInstanceId,
            generation: observation.worker.generation,
            ...observation.statistics,
          };
        }),
      });
      const [nextTransfer] = await fixture.database
        .select()
        .from(partyTransfers)
        .where(eq(partyTransfers.drainId, secondRequest.operationId));
      const nextOperation = { ...operation, operationId: nextTransfer.id };
      expect((await source.advance(nextOperation)).state).toBe(PartyTransferState.PREPARED);
      expect((await source.advance(nextOperation)).state).toBe(PartyTransferState.ACTIVE);
    } finally {
      for (const client of clients) if (client.connection?.isOpen) await client.leave();
      const shutdown = await Promise.allSettled([source.close(), destination.close()]);
      await fixture.close();
      for (const result of shutdown) assert(result.status === 'fulfilled', 'Native process shutdown must settle');
    }
  }, 60000);
});
