import assert from "node:assert/strict";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Room } from "@colyseus/sdk";
import { NativeCoordinationFixture } from "@pleey/backend-coordination/testing";
import {
  type ComposeFleetConfiguration,
  FleetPlatformKind,
  type FleetRuntimeConfiguration,
} from "@pleey/backend-fleet-control/configuration";
import { ProcessFleetFixture } from "@pleey/backend-fleet-control/testing";
import { identityJobQueues } from "@pleey/backend-identity/infrastructure";
import { partyRuntimeQueue } from "@pleey/backend-parties/infrastructure";
import type { WorkerDrainRequest } from "@pleey/backend-parties/lifecycle";
import { NativeWorkerLifecycleFixture } from "@pleey/backend-parties/testing";
import { DistributedRealtimeProcess, type PartyRoomState } from "@pleey/backend-realtime/testing";
import { CoordinationRelayFixture } from "@pleey/backend-worker/testing";
import { sql } from "drizzle-orm";
import { vi } from "vitest";

export class DistributedOrchestrationFixture {
  readonly database: NativeWorkerLifecycleFixture;
  readonly coordination = new NativeCoordinationFixture();
  readonly relay = new CoordinationRelayFixture();
  readonly fleet = new ProcessFleetFixture();
  readonly processes: DistributedRealtimeProcess[] = [];
  readonly rooms: Room<unknown, PartyRoomState>[] = [];
  private databaseUrl!: string;
  private maximumParties?: number;
  configuration!: FleetRuntimeConfiguration & { platform: ComposeFleetConfiguration };

  constructor(
    publicOrigin: string,
    private readonly leaseDurationMs = 3000,
    private readonly realtimeDatabaseConnections = 6,
    readonly persistQueueStats = false,
  ) {
    this.database = new NativeWorkerLifecycleFixture(publicOrigin);
  }

  async open(
    serverUrl: string,
    privateOptions: {
      valkeyUrl: string;
      temporalAddress: string;
      publicOrigin: string;
      routesDirectory: string;
      initialProcesses?: number;
      maximumParties?: number;
    },
  ) {
    await this.database.open(serverUrl);
    for (const queue of [...identityJobQueues, partyRuntimeQueue])
      await this.database.jobs.createQueue(queue.name, queue.options);
    const {
      rows: [database],
    } = await this.database.database.execute<{ name: string }>(sql`SELECT current_database() AS name`);
    const url = new URL(serverUrl);
    url.pathname = `/${database.name}`;
    this.databaseUrl = url.toString();
    this.maximumParties = privateOptions.maximumParties;
    const token = "isolated-fleet-qualification-token-with-no-deployment-value";
    // The coordinator keeps this connection object. Publish the actual endpoint
    // after Nest owns its ephemeral socket, before accepting lifecycle work.
    const fleetConnection = { url: "http://127.0.0.1:0", token };
    await this.coordination.open(privateOptions.temporalAddress, fleetConnection, {
      activityConcurrency: 8,
      workflowConcurrency: 32,
    });
    await vi.waitFor(() => this.coordination.activateVersion(), { timeout: 20000, interval: 200 });
    const probeOrigin = new URL(privateOptions.publicOrigin);
    // The local proxy also proves Host/SNI preservation when probing through a different address.
    if (probeOrigin.hostname === "localhost") probeOrigin.hostname = "127.0.0.1";
    this.configuration = {
      platform: {
        kind: FleetPlatformKind.COMPOSE,
        project: "native-qualification",
        network: "unused-test-network",
        routesDirectory: privateOptions.routesDirectory,
      },
      publicOrigin: privateOptions.publicOrigin,
      routeProbeOrigin: probeOrigin.origin,
      port: 0,
      token,
      realtimePort: 3001,
      reconcileIntervalMs: 1000,
      connection: this.coordination.configuration.connection,
    };
    for (let index = 0; index < (privateOptions.initialProcesses ?? 2); index++)
      await this.startProcess(privateOptions.valkeyUrl);
    fleetConnection.url = await this.fleet.open(this.databaseUrl, this.configuration, this.processes);
    this.configuration = { ...this.configuration, port: Number(new URL(fleetConnection.url).port) };
    await this.relay.open(this.databaseUrl, this.configuration.connection, this.persistQueueStats);
  }
  async restartRelay(namespace = this.configuration.connection.namespace) {
    await this.relay.close();
    await this.relay.open(this.databaseUrl, { ...this.configuration.connection, namespace }, this.persistQueueStats);
  }
  async startProcess(valkeyUrl: string) {
    const process = new DistributedRealtimeProcess();
    this.processes.push(process);
    await process.start(this.databaseUrl, valkeyUrl, this.configuration.connection.address, {
      publicOrigin: this.configuration.publicOrigin,
      deploymentName: this.configuration.connection.deploymentName,
      admit: false,
      leaseDurationMs: this.leaseDurationMs,
      databaseMaxConnections: this.realtimeDatabaseConnections,
      persistQueueStats: this.persistQueueStats,
      maximumParties: this.maximumParties,
    });
    return process;
  }
  async beginDrain(request: WorkerDrainRequest) {
    const response = await fetch(`http://127.0.0.1:${this.configuration.port}/lifecycle/drains/begin`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.configuration.token}`, "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(10000),
    });
    assert(response.ok, `Fleet command failed: ${response.status} ${await response.text()}`);
  }
  async close() {
    const failures: unknown[] = [];
    const clean = async (operation: () => Promise<unknown>) => {
      try {
        await operation();
      } catch (error) {
        failures.push(error);
      }
    };
    if (this.coordination.client && this.database.installationId) {
      await clean(() => this.coordination.deleteSchedule());
    }
    await clean(() => this.fleet.close());
    await clean(() => this.relay.close());
    if (this.coordination.client && this.coordination.configuration) {
      await clean(() => this.coordination.terminateOwnedWorkflows());
    }
    for (const room of this.rooms) if (room.connection?.isOpen) await clean(() => room.leave());
    for (const process of this.processes) await clean(() => process.close());
    await clean(() => this.coordination.close());
    if (this.configuration && this.database.installationId)
      await clean(async () => {
        for (const file of await readdir(this.configuration.platform.routesDirectory)) {
          if (file.startsWith(`pleey-${this.database.installationId}-`) && file.endsWith(".yaml"))
            await rm(join(this.configuration.platform.routesDirectory, file));
        }
      });
    await clean(() => this.database.close());
    if (failures.length) throw new AggregateError(failures, "Distributed fixture cleanup failed");
  }
}
