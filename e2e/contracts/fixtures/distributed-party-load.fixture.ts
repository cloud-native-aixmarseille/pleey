import assert from "node:assert/strict";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client, type Room } from "@colyseus/sdk";
import { parties, partyOwnership, partyTransfers } from "@pleey/backend-database/schema";
import { CoordinationOperationKind, PartyTransferState } from "@pleey/backend-parties/lifecycle";
import {
  GuestCleanupLoad,
  PartyLoadGenerator,
  type PartyRoomState,
  waitForPartyState,
} from "@pleey/backend-realtime/testing";
import { ProcessingLoadFixture } from "@pleey/backend-worker/testing";
import {
  DEFAULT_PARTY_SETTINGS,
  PARTY_PROTOCOL_VERSION,
  PartyCommandKind,
  PartyConnectionIntent,
  PartyHostAction,
  PartyRoundState,
  PartyStatus,
} from "@pleey/domain/party";
import { eq, inArray } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { expect } from "vitest";
import { DistributedOrchestrationFixture } from "./distributed-orchestration.fixture.js";

export interface PartyBurstReport {
  readonly partyId: string;
  readonly roundExecutionId: string;
  readonly outcomes: readonly {
    readonly duration: number;
    readonly submittedAt: number;
    readonly confirmed: boolean;
  }[];
}

interface LoadParty {
  readonly id: string;
  host: Room<unknown, PartyRoomState>;
  observer: Room<unknown, PartyRoomState>;
  readonly headers: Headers;
  readonly selectedActionId: string;
  readonly playerCount: number;
}

export interface PartyRecoveryReport {
  readonly partyId: string;
  readonly interruptedAt: number | null;
  readonly usableAt: number | null;
  readonly reattachmentAt: number | null;
  readonly joinedAt: number | null;
  readonly freshAt: number | null;
  readonly attempts: number;
  readonly duration: number;
  readonly failure: string | null;
}

interface LifecycleTiming {
  readonly operationId: string;
  readonly method: string;
  readonly beganAt: number;
  readonly endedAt: number;
}

/** Native processes/proxy/queues with separate client event loops and declared shared resource contention. */
export class DistributedPartyLoadFixture {
  readonly leaseDurationMs = 8000;
  readonly orchestration: DistributedOrchestrationFixture;
  readonly processing = new ProcessingLoadFixture();
  readonly background = new GuestCleanupLoad();
  readonly generators = Array.from({ length: 5 }, () => new PartyLoadGenerator());
  readonly parties: LoadParty[] = [];

  constructor(private readonly origin: string) {
    // Every native supervisor participates in monitoring the same PostgreSQL queues.
    this.orchestration = new DistributedOrchestrationFixture(origin, this.leaseDurationMs, 3, true);
  }

  async open(
    databaseUrl: string,
    options: { valkeyUrl: string; temporalAddress: string; routesDirectory: string },
    largestParty: number,
  ) {
    const fixture = this.orchestration;
    await fixture.open(databaseUrl, { ...options, publicOrigin: this.origin });
    for (let index = fixture.processes.length; index < 5; index++) await fixture.startProcess(options.valkeyUrl);
    await expect
      .poll(
        async () =>
          (await Promise.all(fixture.processes.map((process) => process.inspect()))).every(
            (worker) => worker.worker?.routeReady,
          ),
        { timeout: 15000 },
      )
      .toBe(true);
    const address = await this.publishMatchmaking(options.routesDirectory);
    for (let index = 0; index < 50; index++) {
      const hostIdentity = await fixture.database.user("registered");
      const { party } = await fixture.database.party(hostIdentity, false);
      const quiz = await fixture.database.quiz(party.gameId, party.id);
      await fixture.database.database
        .update(parties)
        .set({
          settings: { ...DEFAULT_PARTY_SETTINGS, questionReadingTimeSeconds: 0, allowOptionChangeAfterVoting: false },
        })
        .where(eq(parties.id, party.id));
      const join = {
        protocolVersion: PARTY_PROTOCOL_VERSION,
        partyId: party.id,
        intent: PartyConnectionIntent.REATTACH,
      };
      const host = await fixture.processes[index % fixture.processes.length]
        .client(hostIdentity.headers)
        .joinOrCreate<PartyRoomState>("party", { ...join, commandId: uuidv7() });
      fixture.rooms.push(host);
      host.reconnection.enabled = false;
      await waitForPartyState(host, (state) => Boolean(state.common?.partyId));
      const observer = await fixture.processes[0]
        .client(hostIdentity.headers)
        .joinOrCreate<PartyRoomState>("party", { ...join, commandId: uuidv7() });
      fixture.rooms.push(observer);
      observer.reconnection.enabled = false;
      const playerCount = index === 0 ? largestParty : 50;
      const cookies: string[] = [];
      for (let offset = 0; offset < playerCount; offset += 10) {
        cookies.push(
          ...(await Promise.all(
            Array.from({ length: Math.min(10, playerCount - offset) }, async () => {
              const cookie = (await fixture.database.user(true)).headers.get("cookie");
              assert(cookie);
              return cookie;
            }),
          )),
        );
      }
      // Real participants decode on independent devices. Keep a large party's
      // TLS/SDK handshakes from monopolizing one synthetic client event loop.
      await Promise.all(
        this.generators.map((generator, shard) =>
          generator.request(
            {
              type: "connect",
              protocolVersion: PARTY_PROTOCOL_VERSION,
              address,
              origin: this.origin,
              partyId: party.id,
              cookies: cookies.filter((_, position) => position % this.generators.length === shard),
            },
            "connected",
          ),
        ),
      );
      this.parties.push({
        id: party.id,
        host,
        observer,
        headers: hostIdentity.headers,
        selectedActionId: quiz.answers[0].id,
        playerCount,
      });
    }
    await this.background.prepare(fixture.database.database, fixture.persistQueueStats);
    // Keep both real consumers backlogged through the burst, network and lifecycle scenarios.
    await this.processing.prepare(fixture.database.database, {
      submissions: 80,
      persistQueueStats: fixture.persistQueueStats,
    });
  }

  async startBackground(readDelayMs: number) {
    await this.background.start();
    await this.processing.start(readDelayMs);
  }

  async burst(sample: number): Promise<readonly PartyBurstReport[]> {
    const requests = await this.openRounds(sample);
    const sendAt = Date.now() + 1000;
    const reports = await Promise.all(
      this.generators.map((generator) =>
        generator.request<{ reports: PartyBurstReport[] }>(
          { type: "burst-parties", parties: requests, sendAt },
          "parties-complete",
        ),
      ),
    );
    return this.parties.map((party) => {
      const fragments = reports.flatMap((report) => report.reports.filter((row) => row.partyId === party.id));
      assert(fragments.length === this.generators.length);
      assert(fragments.every((fragment) => fragment.roundExecutionId === fragments[0].roundExecutionId));
      const outcomes = fragments.flatMap((fragment) => fragment.outcomes);
      assert(outcomes.length === party.playerCount);
      return { partyId: party.id, roundExecutionId: fragments[0].roundExecutionId, outcomes };
    });
  }

  async openRounds(sample: number) {
    const requests = this.parties.map((party) => ({
      partyId: party.id,
      previousRound: party.host.state.common.roundExecutionId,
      selectedActionId: party.selectedActionId,
    }));
    await Promise.all(
      this.parties.map((party) =>
        party.host.request(PartyCommandKind.HOST, {
          commandId: uuidv7(),
          action: sample === 0 ? PartyHostAction.START : PartyHostAction.RESTART,
          roundExecutionId: party.host.state.common.roundExecutionId || null,
        }),
      ),
    );
    await Promise.all(
      this.parties.map((party) =>
        waitForPartyState(party.host, (state) => state.common.roundState === PartyRoundState.OPEN),
      ),
    );
    return requests;
  }

  async networkRecovery() {
    const partyIds = [this.parties[0].id];
    await this.armRecovery(partyIds, "network");
    await Promise.all(
      this.generators.map((generator) =>
        generator.request({ type: "network-interruption", partyIds }, "network-interrupted"),
      ),
    );
    return this.collectRecovery(partyIds);
  }

  async handover(profileDirectory?: string) {
    const fixture = this.orchestration;
    const { source, affected } = await this.largestPartyOwner();
    const observation = await source.inspect();
    assert(observation.worker);
    await this.armRecovery(affected, "handover");
    await Promise.all(
      this.generators.map((generator) => generator.request({ type: "start-measurement" }, "measurement-started")),
    );
    await Promise.all(
      fixture.processes.map((worker, index) =>
        worker.startMeasurement(profileDirectory ? join(profileDirectory, `handover-${index}.cpuprofile`) : undefined),
      ),
    );
    const operationId = uuidv7();
    const acceptedAt = Date.now();
    await fixture.beginDrain({
      operationId,
      installationId: observation.installationId,
      workerInstanceId: observation.workerInstanceId,
      platformReference: observation.worker.platformReference,
      expectedGeneration: observation.worker.generation,
    });
    const controllers = await this.collectRecovery(affected);
    await expect
      .poll(
        async () => {
          const transfers = await fixture.database.database
            .select()
            .from(partyTransfers)
            .where(eq(partyTransfers.drainId, operationId));
          return (
            transfers.length === affected.length && transfers.every((row) => row.state === PartyTransferState.COMPLETED)
          );
        },
        { timeout: 30000 },
      )
      .toBe(true);
    await this.reattachHosts(affected, false);
    const measured = await Promise.all(fixture.processes.map((worker) => worker.stopMeasurement()));
    const clients = await Promise.all(
      this.generators.map((generator) => generator.request({ type: "stop-measurement" }, "measurement-complete")),
    );
    const timings = measured.flatMap((worker) => worker.lifecycle as LifecycleTiming[]);
    const transfers = await fixture.database.database
      .select()
      .from(partyTransfers)
      .where(eq(partyTransfers.drainId, operationId));
    const movement = transfers.map((transfer) => {
      const quiesce = timings.find((item) => item.operationId === transfer.id && item.method === "cutoverParty");
      const resumed = timings.find(
        (item) => item.operationId === transfer.id && item.method === "resumeTransferredParty",
      );
      const activated = timings.find((item) => item.operationId === transfer.id && item.method === "activateParty");
      const disposed = timings.find(
        (item) => item.operationId === transfer.id && item.method === "disposeTransferredParty",
      );
      assert(quiesce && resumed && activated && disposed);
      return {
        partyId: transfer.partyId,
        quiescedAt: quiesce.beganAt,
        activatedAt: activated.endedAt,
        sourceDisposedAt: disposed.endedAt,
        pauseMs: resumed.endedAt - quiesce.beganAt,
      };
    });
    return {
      acceptedAt,
      controllers: controllers.map((controller) => ({
        ...controller,
        // Include quiescence before socket closure in each controller's interruption budget.
        duration: controller.usableAt
          ? controller.usableAt - movement.find((item) => item.partyId === controller.partyId)!.quiescedAt
          : controller.duration,
      })),
      movement,
      measured,
      clients,
      coordination: await this.coordinationTimings(transfers),
    };
  }

  async crashRecovery(trace: boolean) {
    const { source, affected } = await this.largestPartyOwner();
    const survivors = trace
      ? this.orchestration.processes.filter((worker) => worker !== source && worker.isRunning)
      : [];
    await Promise.all(survivors.map((worker) => worker.startMeasurement(undefined, true)));
    await this.armRecovery(affected, "crash");
    const faultAt = Date.now();
    await source.crash();
    // Host reconnection is independent of every player's recovery, as in actual browser tabs.
    const [controllers, hosts] = await Promise.all([
      this.collectRecovery(affected),
      this.reattachHosts(affected, true),
    ]);
    const transfers = await this.orchestration.database.database
      .select()
      .from(partyTransfers)
      .where(inArray(partyTransfers.partyId, affected));
    return {
      faultAt,
      measurements: await Promise.all(survivors.map((worker) => worker.stopMeasurement())),
      controllers: controllers.map((controller) => ({
        ...controller,
        duration: (controller.usableAt ?? Date.now()) - faultAt,
      })),
      hosts: hosts.map((host) => ({ ...host, duration: host.usableAt - faultAt })),
      coordination: await this.coordinationTimings(
        transfers.filter((row) => row.createdAt.getTime() >= faultAt),
        trace ? faultAt : undefined,
      ),
    };
  }

  private async coordinationTimings(transfers: readonly (typeof partyTransfers.$inferSelect)[], faultAt?: number) {
    return Promise.all(
      transfers.map(async (transfer) => {
        const workflowId = `pleey-${transfer.installationId}-${CoordinationOperationKind.TRANSFER}-${transfer.id}`;
        const history = await this.orchestration.coordination.client.workflow.getHandle(workflowId).fetchHistory();
        const events = history.events ?? [];
        const timestamp = (event: (typeof events)[number] | undefined) => {
          assert(event?.eventTime?.seconds != null);
          return Number(event.eventTime.seconds) * 1000 + (event.eventTime.nanos ?? 0) / 1e6;
        };
        const scheduled = events.find(
          (event) => event.activityTaskScheduledEventAttributes?.activityType?.name === "prepareTransfer",
        );
        assert(scheduled?.eventId);
        const started = events.find(
          (event) =>
            event.activityTaskStartedEventAttributes?.scheduledEventId?.toString() === scheduled.eventId!.toString(),
        );
        const completed = events.find(
          (event) =>
            event.activityTaskCompletedEventAttributes?.scheduledEventId?.toString() === scheduled.eventId!.toString(),
        );
        assert(transfer.coordinationStartedAt);
        return {
          operationId: transfer.id,
          ...(faultAt === undefined
            ? {}
            : {
                requestedAfterFaultMs: transfer.createdAt.getTime() - faultAt,
                activatedAfterFaultMs: transfer.activatedAt ? transfer.activatedAt.getTime() - faultAt : null,
                partyId: transfer.partyId,
              }),
          deliveryMs:
            timestamp(events.find((event) => event.workflowExecutionStartedEventAttributes)) -
            transfer.createdAt.getTime(),
          preparationWaitAndRetryMs: timestamp(started) - timestamp(scheduled),
          preparationExecutionMs: timestamp(completed) - timestamp(started),
          preparationAttempts: started?.activityTaskStartedEventAttributes?.attempt ?? 0,
          preparationLastFailure: started?.activityTaskStartedEventAttributes?.lastFailure?.message ?? null,
        };
      }),
    );
  }

  private async largestPartyOwner() {
    const ownership = await this.orchestration.database.database
      .select()
      .from(partyOwnership)
      .where(
        inArray(
          partyOwnership.partyId,
          this.parties.map((party) => party.id),
        ),
      );
    const owner = ownership.find((row) => row.partyId === this.parties[0].id);
    assert(owner);
    const processes = await Promise.all(
      this.orchestration.processes
        .filter((worker) => worker.isRunning)
        .map(async (worker) => ({ worker, observation: await worker.inspect() })),
    );
    const source = processes.find((worker) => worker.observation.workerInstanceId === owner.workerInstanceId)?.worker;
    assert(source);
    return {
      source,
      affected: ownership.filter((row) => row.workerInstanceId === owner.workerInstanceId).map((row) => row.partyId),
    };
  }

  private async armRecovery(partyIds: readonly string[], kind: string) {
    await Promise.all(
      this.generators.map((generator) => generator.request({ type: "arm-recovery", partyIds, kind }, "recovery-armed")),
    );
  }

  private async collectRecovery(partyIds: readonly string[]) {
    const results = await Promise.all(
      this.generators.map((generator) =>
        generator.request<{ outcomes: PartyRecoveryReport[] }>(
          { type: "collect-recovery", partyIds },
          "recovery-complete",
        ),
      ),
    );
    return results.flatMap((result) => result.outcomes);
  }

  private async reattachHosts(partyIds: readonly string[], crash: boolean) {
    return Promise.all(
      this.parties
        .filter((party) => partyIds.includes(party.id))
        .map(async (party) => {
          const client = new Client(`${this.origin}/realtime/load/${this.orchestration.database.installationId}`, {
            headers: { cookie: party.headers.get("cookie")!, origin: this.origin },
          });
          const previous = party.host;
          const request = {
            protocolVersion: PARTY_PROTOCOL_VERSION,
            partyId: party.id,
            intent: PartyConnectionIntent.REATTACH,
            commandId: uuidv7(),
            reconnectionProof: previous.reconnectionToken,
          };
          const deadline = Date.now() + 30000;
          let attempt = 0;
          for (;;) {
            try {
              party.host = await client.joinOrCreate<PartyRoomState>("party", request);
              break;
            } catch (error) {
              if (
                Date.now() >= deadline ||
                (error && typeof error === "object" && "code" in error && [403, 426].includes(Number(error.code)))
              )
                throw error;
              await delay(Math.min(2000, 250 * 2 ** Math.min(attempt++, 3)));
            }
          }
          party.host.reconnection.enabled = false;
          this.orchestration.rooms.push(party.host);
          await waitForPartyState(party.host, (state) => Boolean(state.connections?.get(party.host.sessionId)));
          const controller = party.host.state.connections.get(party.host.sessionId)!;
          if (crash && !controller.canControl)
            await party.host.request(PartyCommandKind.CONTROL, {
              commandId: uuidv7(),
              expectedGeneration: controller.controllerGeneration,
            });
          await waitForPartyState(
            party.host,
            (state) =>
              state.connections.get(party.host.sessionId)?.canControl === true &&
              state.common.status === (crash ? PartyStatus.PAUSED : PartyStatus.ACTIVE),
          );
          const usableAt = Date.now();
          party.observer = await client.joinOrCreate<PartyRoomState>("party", {
            protocolVersion: PARTY_PROTOCOL_VERSION,
            partyId: party.id,
            intent: PartyConnectionIntent.REATTACH,
            commandId: uuidv7(),
          });
          party.observer.reconnection.enabled = false;
          this.orchestration.rooms.push(party.observer);
          return { partyId: party.id, usableAt };
        }),
    );
  }

  private async publishMatchmaking(directory: string) {
    const fixture = this.orchestration;
    const key = `pleey-${fixture.database.installationId}-matchmaking`;
    const prefix = `/realtime/load/${fixture.database.installationId}`;
    const origin = new URL(this.origin);
    const file = join(directory, `${key}.yaml`);
    const temporary = `${file}.pending`;
    await writeFile(
      temporary,
      JSON.stringify({
        http: {
          routers: {
            [key]: {
              rule: `Host(\`${origin.hostname}\`) && PathPrefix(\`${prefix}\`)`,
              service: key,
              middlewares: [key],
              ...(origin.protocol === "https:" ? { tls: {} } : {}),
            },
          },
          services: {
            [key]: {
              loadBalancer: {
                servers: fixture.processes.map((worker) => ({ url: `http://127.0.0.1:${worker.realtimePort}` })),
                healthCheck: { path: "/instance", interval: "500ms", timeout: "250ms" },
              },
            },
          },
          middlewares: { [key]: { stripPrefix: { prefixes: [prefix] } } },
        },
      }),
    );
    await rename(temporary, file);
    const address = this.origin + prefix;
    await expect.poll(async () => (await fetch(address + "/instance")).status, { timeout: 10000 }).toBe(200);
    return address;
  }

  async close() {
    const results = await Promise.allSettled(this.generators.map((generator) => generator.close()));
    for (const resource of [this.processing, this.background, this.orchestration]) {
      try {
        await resource.close();
      } catch (reason) {
        results.push({ status: "rejected", reason });
      }
    }
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length)
      throw new AggregateError(
        failures.map((result) => result.reason),
        "Distributed load cleanup failed",
      );
  }
}
