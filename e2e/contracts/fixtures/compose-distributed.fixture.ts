import assert from "node:assert/strict";
import { type ExecFileOptions, execFile } from "node:child_process";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";
import { AppEnvironment } from "@pleey/backend-configuration";
import { readDatabaseConfiguration } from "@pleey/backend-database/configuration";
import { createDatabase } from "@pleey/backend-database/runtime";

const execute = promisify(execFile);
export interface ComposeWorker {
  readonly Id: string;
  readonly Config: { readonly Labels: Record<string, string> };
  readonly State: {
    readonly Running: boolean;
    readonly Paused: boolean;
    readonly Health?: { readonly Status: string };
  };
}

/** Native CLI qualification against the explicitly supplied, disposable production fixture. */
export class ComposeDistributedFixture {
  private readonly root = resolve(import.meta.dirname, "../../..");
  private readonly options: string[];
  private readonly stopping = new AbortController();
  private readonly commands = new Set<Promise<void>>();
  private project!: string;
  private databaseOpen = false;
  database!: ReturnType<typeof createDatabase>;
  origin!: string;
  temporal!: { address: string; namespace: string; deploymentName: string; buildId: string };

  constructor(private readonly directory: string) {
    this.options = [
      "--env-file",
      join(directory, "compose.env"),
      "-f",
      "docker/compose/production.yaml",
      "-f",
      "docker/compose/production.distributed.yaml",
      "-f",
      "scripts/test-utils/fixtures/distributed-production.compose.yaml",
      "-f",
      join(directory, "qualification.json"),
    ];
  }

  private run(command: string, args: string[], options: ExecFileOptions = {}, cleanup = false) {
    const startedAt = performance.now();
    const execution = execute(command, args, {
      cwd: this.root,
      timeout: 120000,
      maxBuffer: 2 * 1024 * 1024,
      signal: cleanup ? undefined : this.stopping.signal,
      ...options,
      encoding: "utf8",
    });
    const closed = new Promise<void>((resolve) => execution.child.once("close", () => resolve()));
    this.commands.add(closed);
    void closed.then(() => this.commands.delete(closed));
    const record = (outcome: string, stderr: string) =>
      appendFile(
        join(this.directory, "commands.log"),
        `${JSON.stringify({
          at: new Date().toISOString(),
          command: basename(command),
          action: args.slice(0, 2),
          outcome,
          elapsedMs: performance.now() - startedAt,
          stderr: stderr.slice(-16000),
        })}\n`,
      );
    // Keep operational stderr and timings across replacement/restore, which
    // removes old container logs. Never record inspect/config stdout or secrets.
    return execution.then(
      async (result) => {
        await record("succeeded", result.stderr);
        return result;
      },
      async (error) => {
        await record("failed", error.stderr ?? error.message);
        throw error;
      },
    );
  }

  private async docker(args: string[], cleanup = false) {
    return (await this.run("docker", args, {}, cleanup)).stdout.trim();
  }

  async open() {
    const config = JSON.parse(await this.docker(["compose", ...this.options, "config", "--format", "json"]));
    this.project = config.name;
    this.origin = config.services["backend-http"].environment.FRONTEND_URL;
    const temporalId = await this.docker(["compose", ...this.options, "ps", "--quiet", "temporal"]);
    const [temporal] = JSON.parse(await this.docker(["inspect", temporalId]));
    const [temporalPort] = temporal.NetworkSettings.Ports["7233/tcp"];
    assert.equal(temporalPort.HostIp, "127.0.0.1", "Qualification Temporal must be loopback-only.");
    const coordination = config.services["backend-coordination"].environment;
    this.temporal = {
      address: `${temporalPort.HostIp}:${temporalPort.HostPort}`,
      namespace: coordination.TEMPORAL_NAMESPACE,
      deploymentName: coordination.TEMPORAL_DEPLOYMENT_NAME,
      buildId: coordination.TEMPORAL_WORKER_BUILD_ID,
    };
    const url = new URL(await readFile(config.secrets["database-url"].file, "utf8"));
    const id = await this.docker(["compose", ...this.options, "ps", "--quiet", url.hostname]);
    const [postgres] = JSON.parse(await this.docker(["inspect", id]));
    const [port] = postgres.NetworkSettings.Ports["5432/tcp"];
    assert.equal(port.HostIp, "127.0.0.1", "Qualification database must be loopback-only.");
    url.hostname = port.HostIp;
    url.port = port.HostPort;
    this.database = createDatabase(
      readDatabaseConfiguration(new AppEnvironment({ DATABASE_URL: url.toString(), DATABASE_MAX_CONNECTIONS: "2" })),
    );
    this.databaseOpen = true;
  }

  async httpOrigin() {
    const binding = await this.docker(["compose", ...this.options, "port", "gateway", "8080"]);
    const address = new URL(`http://${binding}`);
    assert.equal(address.hostname, "127.0.0.1", "Qualification HTTP must be loopback-only.");
    address.hostname = new URL(this.origin).hostname;
    return address.origin;
  }

  async workers(service = "backend-realtime", cleanup = false): Promise<ComposeWorker[]> {
    const ids = await this.docker(
      [
        "ps",
        "--quiet",
        "--no-trunc",
        "--filter",
        `label=com.docker.compose.project=${this.project}`,
        "--filter",
        `label=com.docker.compose.service=${service}`,
      ],
      cleanup,
    );
    return ids ? JSON.parse(await this.docker(["inspect", ...ids.split(/\s+/)], cleanup)) : [];
  }

  async coordinationPaused(paused: boolean, cleanup = false) {
    const workers = await this.workers("backend-coordination", cleanup);
    if (!cleanup) assert(workers.length > 0, "The native versioned coordination worker must exist.");
    for (const worker of workers) {
      if (worker.State.Paused !== paused) await this.docker([paused ? "pause" : "unpause", worker.Id], cleanup);
    }
  }

  async fleetPaused(paused: boolean, cleanup = false) {
    for (const worker of await this.workers("backend-fleet-control", cleanup)) {
      if (worker.State.Paused !== paused) await this.docker([paused ? "pause" : "unpause", worker.Id], cleanup);
    }
  }

  async coordinationVersion(buildId: string, signal: AbortSignal) {
    const file = join(this.directory, "qualification.json");
    const configuration = JSON.parse(await readFile(file, "utf8"));
    configuration.services["backend-coordination"] = { environment: { TEMPORAL_WORKER_BUILD_ID: buildId } };
    await writeFile(file, JSON.stringify(configuration));
    await this.run(
      process.execPath,
      ["docker/compose/distributed.mjs", "coordination", join(this.directory, "state"), ...this.options],
      { signal, timeout: 420000 },
    );
  }

  async rejectedReduction() {
    return this.docker([
      "compose",
      "--parallel",
      "1",
      ...this.options,
      "up",
      "-d",
      "--no-deps",
      "--no-recreate",
      "--scale",
      "backend-realtime=1",
      "backend-realtime",
    ]);
  }

  async scale(replicas: number, signal?: AbortSignal) {
    return this.run(
      process.execPath,
      ["docker/compose/distributed.mjs", "realtime", join(this.directory, "state"), ...this.options],
      {
        cwd: this.root,
        env: { ...process.env, PLEEY_REALTIME_REPLICAS: String(replicas) },
        timeout: 240000,
        maxBuffer: 2 * 1024 * 1024,
        signal: signal ? AbortSignal.any([signal, this.stopping.signal]) : this.stopping.signal,
      },
    );
  }

  async replace() {
    const file = join(this.directory, "qualification.json");
    const configuration = JSON.parse(await readFile(file, "utf8"));
    configuration.services["backend-realtime"] = {
      labels: { "io.pleey.qualification.replacement": crypto.randomUUID() },
    };
    await writeFile(file, JSON.stringify(configuration));
    await this.scale(2);
  }

  async restore() {
    this.databaseOpen = false;
    await this.database.$client.end();
    await this.run(
      process.execPath,
      ["scripts/test-utils/restore-distributed-compose.mjs", this.directory, ...this.options],
      { timeout: 300000 },
    );
    await this.open();
  }

  async close() {
    this.stopping.abort();
    await Promise.allSettled([...this.commands]);
    try {
      await this.coordinationPaused(false, true);
      await this.fleetPaused(false, true);
    } finally {
      if (this.databaseOpen) {
        this.databaseOpen = false;
        await this.database.$client.end();
      }
    }
  }
}
