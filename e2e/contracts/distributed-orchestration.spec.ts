import assert from "node:assert/strict";
import {
  DatabasePartyStatus,
  parties,
  partyOwnership,
  partyTransfers,
  roundExecutions,
  workerDrains,
} from "@pleey/backend-database/schema";
import { COORDINATION_START_QUEUE } from "@pleey/backend-parties/infrastructure";
import {
  CoordinationOperationKind,
  PartyTransferKind,
  PartyTransferState,
  WorkerDrainState,
} from "@pleey/backend-parties/lifecycle";
import { type PartyRoomState, waitForPartyState } from "@pleey/backend-realtime/testing";
import {
  DEFAULT_PARTY_SETTINGS,
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  PartyHostAction,
  PartyRoundState,
} from "@pleey/domain/party";
import { WorkflowNotFoundError } from "@temporalio/client";
import { and, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { describe, expect, it, onTestFinished } from "vitest";
import { DistributedOrchestrationFixture } from "./fixtures/distributed-orchestration.fixture.js";

const databaseUrl = process.env.PLEEY_TEST_DATABASE_URL;
const valkeyUrl = process.env.PLEEY_TEST_VALKEY_URL;
const temporalAddress = process.env.PLEEY_TEST_TEMPORAL_ADDRESS;
const publicOrigin = process.env.PLEEY_TEST_PROXY_ORIGIN;
const routesDirectory = process.env.PLEEY_TEST_ROUTES_DIRECTORY;

describe.runIf(Boolean(databaseUrl && valkeyUrl && temporalAddress && publicOrigin && routesDirectory))(
  "Distributed orchestration",
  () => {
    it("relieves sustained occupancy with one native handover while both workers keep serving", async () => {
      assert(databaseUrl && valkeyUrl && temporalAddress && publicOrigin && routesDirectory);
      const fixture = new DistributedOrchestrationFixture(publicOrigin);
      onTestFinished(() => fixture.close());
      await fixture.open(databaseUrl, {
        valkeyUrl,
        temporalAddress,
        publicOrigin,
        routesDirectory,
        initialProcesses: 1,
        maximumParties: 2,
      });
      await expect
        .poll(async () => (await fixture.processes[0].inspect()).worker?.routeReady, { timeout: 15000 })
        .toBe(true);
      const hostIdentity = await fixture.database.user("registered");
      for (let index = 0; index < 2; index++) {
        const { party } = await fixture.database.party(hostIdentity, false);
        const host = await fixture.processes[0].client(hostIdentity.headers).joinOrCreate<PartyRoomState>("party", {
          protocolVersion: PARTY_PROTOCOL_VERSION,
          partyId: party.id,
          intent: PartyConnectionIntent.REATTACH,
          commandId: uuidv7(),
        });
        host.reconnection.enabled = false;
        fixture.rooms.push(host);
        await waitForPartyState(host, (state) => Boolean(state.common?.partyId));
      }
      const source = await fixture.processes[0].inspect();
      expect(source.statistics.parties).toBe(2);
      const destination = await fixture.startProcess(valkeyUrl);
      await expect.poll(async () => (await destination.inspect()).worker?.routeReady, { timeout: 15000 }).toBe(true);
      expect(await fixture.database.database.select().from(partyTransfers)).toEqual([]);
      await expect
        .poll(
          async () => {
            const records = await fixture.database.database.select().from(partyTransfers);
            return records.length === 1 && records[0].state === PartyTransferState.COMPLETED;
          },
          { timeout: 45000, interval: 250 },
        )
        .toBe(true);
      const [moved] = await fixture.database.database.select().from(partyTransfers);
      expect(moved).toMatchObject({
        kind: PartyTransferKind.HANDOVER,
        drainId: null,
        sourceWorkerInstanceId: source.workerInstanceId,
        destinationWorkerInstanceId: (await destination.inspect()).workerInstanceId,
      });
      const current = await Promise.all(fixture.processes.map((process) => process.inspect()));
      expect(current.map((worker) => worker.statistics.parties)).toEqual([1, 1]);
      expect(current.every((worker) => worker.statistics.available && worker.worker?.drainId === null)).toBe(true);
    }, 75000);

    it("relays an idempotent native workflow, drains through the proxy, and recovers a later crash without a browser", async () => {
      // Arrange: independent Node processes, native queues/engine/database and an externally provisioned Traefik.
      assert(databaseUrl && valkeyUrl && temporalAddress && publicOrigin && routesDirectory);
      const fixture = new DistributedOrchestrationFixture(publicOrigin);
      onTestFinished(() => fixture.close());
      await fixture.open(databaseUrl, { valkeyUrl, temporalAddress, publicOrigin, routesDirectory });
      await expect
        .poll(
          async () =>
            (await Promise.all(fixture.processes.map((process) => process.inspect()))).every(
              (worker) => worker.worker?.routeReady,
            ),
          { timeout: 15000 },
        )
        .toBe(true);
      const hostIdentity = await fixture.database.user("registered");
      const { party } = await fixture.database.party(hostIdentity, false);
      await fixture.database.quiz(party.gameId, party.id);
      await fixture.database.database
        .update(parties)
        .set({
          settings: { ...DEFAULT_PARTY_SETTINGS, questionReadingTimeSeconds: 0 },
        })
        .where(eq(parties.id, party.id));
      const host = await fixture.processes[0].client(hostIdentity.headers).joinOrCreate<PartyRoomState>("party", {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId: party.id,
        intent: PartyConnectionIntent.REATTACH,
        commandId: uuidv7(),
      });
      fixture.rooms.push(host);
      host.reconnection.enabled = false;
      await waitForPartyState(host, (state) => Boolean(state.common?.partyId));
      const guestIdentity = await fixture.database.user(true);
      const player = await fixture.processes[0].client(guestIdentity.headers).joinOrCreate<PartyRoomState>("party", {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId: party.id,
        intent: PartyConnectionIntent.JOIN,
        commandId: uuidv7(),
        displayName: "Native orchestration player",
      });
      fixture.rooms.push(player);
      player.reconnection.enabled = false;
      await host.request(PartyCommandKind.HOST, {
        commandId: uuidv7(),
        action: PartyHostAction.START,
        roundExecutionId: null,
      });
      await waitForPartyState(host, (state) => state.common?.roundState === PartyRoundState.OPEN);
      const roundId = host.state.common.roundExecutionId;
      const [owner] = await fixture.database.database
        .select()
        .from(partyOwnership)
        .where(eq(partyOwnership.partyId, party.id));
      const processes = await Promise.all(
        fixture.processes.map(async (process) => ({ process, observation: await process.inspect() })),
      );
      const source = processes.find((value) => value.observation.workerInstanceId === owner.workerInstanceId);
      assert(source?.observation.worker);
      const request = {
        installationId: source.observation.installationId,
        workerInstanceId: source.observation.workerInstanceId,
        platformReference: source.observation.worker.platformReference,
        expectedGeneration: source.observation.worker.generation,
        operationId: uuidv7(),
      };

      // Isolate a Temporal outage to this relay. A missing namespace rejects real start RPCs.
      await fixture.restartRelay(`unavailable-${request.operationId}`);
      // A malformed delivery in the same native batch must not roll back a valid start.
      const invalidJob = await fixture.database.jobs.send(COORDINATION_START_QUEUE, { version: 0 });
      assert(invalidJob);
      // Act: duplicate the accepted intent and its native delivery. No test calls a transfer activity.
      await fixture.beginDrain(request);
      await fixture.beginDrain(request);
      const operation = {
        version: 1,
        installationId: request.installationId,
        operationId: request.operationId,
        kind: CoordinationOperationKind.DRAIN,
      };
      const retry = await fixture.database.jobs.send(COORDINATION_START_QUEUE, operation);
      assert(retry);
      await expect
        .poll(async () => (await fixture.database.jobs.getJobById(COORDINATION_START_QUEUE, retry))?.output, {
          timeout: 10000,
        })
        .toEqual({ code: "COORDINATION_START_DELIVERY_FAILED" });
      const readDrain = async () => {
        const [drain] = await fixture.database.database
          .select()
          .from(workerDrains)
          .where(eq(workerDrains.id, request.operationId));
        return drain;
      };
      expect((await readDrain()).coordinationStartedAt).toBeNull();
      await fixture.restartRelay();
      const hook = await source.process.preStop(fixture.coordination.configuration.fleet);
      expect(JSON.parse(hook.stdout)).toEqual({ operationId: request.operationId, state: WorkerDrainState.COMPLETED });
      await expect(
        source.process.preStop({
          ...fixture.coordination.configuration.fleet,
          token: "invalid-test-fleet-token-with-no-authorization",
        }),
      ).rejects.toThrow("WORKER_REMOVAL_DEFERRED");
      const workflowId = `pleey-${request.installationId}-${CoordinationOperationKind.DRAIN}-${request.operationId}`;
      const execution = fixture.coordination.client.workflow.getHandle(workflowId);
      await execution.result();
      const originalRun = (await execution.describe()).runId;
      const redeliver = async () => {
        const id = await fixture.database.jobs.send(COORDINATION_START_QUEUE, operation);
        assert(id);
        await expect
          .poll(async () => (await fixture.database.jobs.getJobById(COORDINATION_START_QUEUE, id))?.state, {
            timeout: 10000,
          })
          .toBe("completed");
      };
      await redeliver();
      const [moved] = await fixture.database.database
        .select()
        .from(partyTransfers)
        .where(eq(partyTransfers.drainId, request.operationId));
      expect(moved.kind).toBe(PartyTransferKind.HANDOVER);
      expect((await source.process.inspect()).statistics.parties).toBe(0);
      await expect
        .poll(async () => (await fixture.database.transfers.read(moved.id))?.state, { timeout: 10000 })
        .toBe(PartyTransferState.COMPLETED);
      expect((await execution.describe()).runId).toBe(originalRun);
      // Model retention expiry by removing only this fixture's completed run, never the namespace.
      const completed = await readDrain();
      expect(completed.state).toBe(WorkerDrainState.COMPLETED);
      await fixture.coordination.client.workflowService.deleteWorkflowExecution({
        namespace: fixture.configuration.connection.namespace,
        workflowExecution: { workflowId, runId: originalRun },
      });
      const rejectedDelivery = await fixture.database.jobs.getJobById(COORDINATION_START_QUEUE, invalidJob);
      expect(rejectedDelivery?.retryCount).toBeGreaterThan(0);
      expect(rejectedDelivery?.output).toEqual({ code: "COORDINATION_START_DELIVERY_FAILED" });

      // A replacement is ready before the authoritative successor abruptly disappears.
      await source.process.close();
      const replacement = await fixture.startProcess(valkeyUrl);
      await expect.poll(async () => (await replacement.inspect()).worker?.routeReady, { timeout: 15000 }).toBe(true);
      const successor = processes.find(
        (value) => value.observation.workerInstanceId === moved.destinationWorkerInstanceId,
      );
      assert(successor);
      await successor.process.crash();

      // Assert: only native scheduled reconciliation triggers recovery; no browser reconnects.
      await expect
        .poll(
          async () => {
            const [row] = await fixture.database.database.select().from(parties).where(eq(parties.id, party.id));
            return row.status;
          },
          { timeout: 15000 },
        )
        .toBe(DatabasePartyStatus.PAUSED);
      await expect
        .poll(
          async () => {
            const recovered = await fixture.database.database
              .select()
              .from(partyTransfers)
              .where(and(eq(partyTransfers.partyId, party.id), eq(partyTransfers.kind, PartyTransferKind.RECOVERY)));
            return recovered.some((operation) => operation.state === PartyTransferState.COMPLETED);
          },
          { timeout: 15000 },
        )
        .toBe(true);
      const [round] = await fixture.database.database
        .select()
        .from(roundExecutions)
        .where(eq(roundExecutions.id, roundId));
      expect(round).toMatchObject({ state: PartyRoundState.INTERRUPTED, scoringExcluded: true });
      const [recovered] = await fixture.database.database
        .select()
        .from(partyOwnership)
        .where(eq(partyOwnership.partyId, party.id));
      expect(recovered.workerInstanceId).toBe((await replacement.inspect()).workerInstanceId);
      expect(recovered.generation).toBeGreaterThan(owner.generation);

      const historyGone = async () => {
        try {
          await execution.describe();
          return false;
        } catch (error) {
          if (!(error instanceof WorkflowNotFoundError)) throw error;
          return true;
        }
      };
      await expect.poll(historyGone, { timeout: 45000, interval: 500 }).toBe(true);
      await redeliver();
      expect(await historyGone()).toBe(true);
      expect(await readDrain()).toEqual(completed);
      expect(
        await fixture.database.database
          .select({ id: partyTransfers.id })
          .from(partyTransfers)
          .where(eq(partyTransfers.drainId, request.operationId)),
      ).toEqual([{ id: moved.id }]);
    }, 90000);
  },
);
