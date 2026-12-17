import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const execute = promisify(execFile);
const locked = process.argv[2] === "--locked";
const [action, stateDirectory, ...options] = process.argv.slice(locked ? 3 : 2);
assert(
  ["realtime", "coordination", "retire", "cancel"].includes(action) && stateDirectory && options.length,
  "Usage: node docker/compose/distributed.mjs realtime|coordination|retire|cancel STATE_DIRECTORY [Compose options]",
);
const stopping = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stopping.abort());

async function docker(args, { quiet = false, timeout = 60000, signal = stopping.signal } = {}) {
  try {
    const result = await execute("docker", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024, timeout, signal });
    if (!quiet && result.stderr) process.stderr.write(result.stderr);
    return result.stdout.trim();
  } catch (error) {
    // Docker stderr contains operational diagnostics, never the interpolated configuration or secret contents.
    if (!quiet && error.stderr) process.stderr.write(error.stderr);
    throw error;
  }
}
const compose = (args, settings) => docker(["compose", "--parallel", "1", ...options, ...args], settings);
const configuration = JSON.parse(await compose(["config", "--format", "json"], { quiet: true }));
const project = configuration.name;
assert(/^[a-z0-9][a-z0-9_-]{0,62}$/.test(project), "A bounded Compose project name is required.");
const realtime = configuration.services["backend-realtime"];
const coordination = configuration.services["backend-coordination"];
assert(
  realtime?.environment?.PLEEY_CAPABILITY_DISTRIBUTED_PARTIES === "true" && coordination,
  "Provide the distributed Compose configuration.",
);

async function containers(service, signal = stopping.signal) {
  const ids = await docker(
    [
      "ps",
      "--all",
      "--quiet",
      "--no-trunc",
      "--filter",
      `label=com.docker.compose.project=${project}`,
      "--filter",
      `label=com.docker.compose.service=${service}`,
    ],
    { signal },
  );
  return ids ? JSON.parse(await docker(["inspect", ...ids.split(/\s+/)], { quiet: true, signal })) : [];
}

async function retry(operation, budgetMs = 300000) {
  const signal = AbortSignal.any([stopping.signal, AbortSignal.timeout(budgetMs)]);
  for (;;) {
    signal.throwIfAborted();
    try {
      return await operation(signal);
    } catch (error) {
      if (signal.aborted) throw error;
      process.stderr.write("Lifecycle operation deferred; retrying with the existing native identities.\n");
      await delay(1000, undefined, { signal });
    }
  }
}

async function cancelDrains(signal = stopping.signal) {
  for (const container of await containers("backend-realtime", signal)) {
    if (!container.State.Running) continue;
    await docker(
      ["exec", container.Id, "node", "node_modules/@pleey/backend-realtime/dist/commands/pre-stop.js", "cancel"],
      { timeout: 35000, signal },
    );
  }
}

async function applyRealtime() {
  const replicas = realtime.deploy?.replicas ?? 1;
  assert(Number.isSafeInteger(replicas) && replicas > 0, "Use a positive configured realtime count.");
  // Reopen any retained source after an interrupted earlier command before reusing native selection.
  await retry(cancelDrains);
  const current = (await containers("backend-realtime")).filter(
    (container) => container.Config.Labels["com.docker.compose.oneoff"] === "False",
  );
  const hash = (await compose(["config", "--hash", "backend-realtime"])).split(/\s+/).at(-1);
  assert(/^[a-f0-9]{64}$/.test(hash), "Unable to read the native Compose service identity.");
  const imageId = await docker(["image", "inspect", "--format", "{{.Id}}", realtime.image]);
  const replacement = current.some(
    (container) => container.Image !== imageId || container.Config.Labels["com.docker.compose.config-hash"] !== hash,
  );
  const up = (count, preserve, signal) =>
    compose(
      [
        "up",
        "-d",
        "--no-deps",
        "--wait",
        "--wait-timeout",
        "90",
        "--scale",
        `backend-realtime=${count}`,
        ...(preserve ? ["--no-recreate"] : []),
        "backend-realtime",
      ],
      { timeout: 180000, signal },
    );
  if (replacement && current.length) {
    const overlap = Math.max(current.length, replicas) + 1;
    await retry((signal) => up(overlap, true, signal));
    await retry((signal) => up(overlap, false, signal));
  }
  await retry((signal) => up(replicas, false, signal));
}

const deploymentName = coordination.environment.TEMPORAL_DEPLOYMENT_NAME;
const buildId = coordination.environment.TEMPORAL_WORKER_BUILD_ID;
assert(
  deploymentName && /^[A-Za-z0-9._-]{1,128}$/.test(buildId),
  "An immutable coordination release identity is required.",
);

const describeDeployment = (signal) =>
  compose(
    [
      "run",
      "--rm",
      "--no-deps",
      "--entrypoint",
      "sh",
      "temporal-namespace",
      "/pleey/cli.sh",
      "--command-timeout",
      "10s",
      "--output",
      "json",
      "worker",
      "deployment",
      "describe",
      "--name",
      deploymentName,
    ],
    { quiet: true, signal },
  );

const retirementReadTimeoutMs = 60000;
async function retireVersions(remainingMs = retirementReadTimeoutMs) {
  assert(remainingMs > 0, "Old coordination versions remain required. They are retained; rerun retirement later.");
  const deployment = JSON.parse(await retry(describeDeployment, Math.min(remainingMs, retirementReadTimeoutMs)));
  const protectedVersions = new Set([
    deployment.routingConfig.currentVersionBuildID,
    deployment.routingConfig.rampingVersionBuildID,
  ]);
  let retained = 0;
  for (const container of await containers("backend-coordination")) {
    const version = container.Config.Labels["io.pleey.coordination.build-id"];
    if (
      !version ||
      container.Config.Labels["io.pleey.coordination.deployment"] !== deploymentName ||
      protectedVersions.has(version)
    )
      continue;
    const summary = deployment.versionSummaries.find((entry) => entry.BuildID === version);
    if (summary?.drainageStatus !== "drained") {
      retained++;
      continue;
    }
    // Native drainage evidence authorizes stopping this exact retained executable. No workflow is reset or deleted.
    await docker(["stop", "--timeout", "45", container.Id]);
    await docker(["rm", container.Id]);
  }
  return retained;
}

async function applyCoordination() {
  const name = `${project}-coordination-${buildId}`;
  const existing = (await containers("backend-coordination")).find((container) => container.Name === `/${name}`);
  const imageId = await docker(["image", "inspect", "--format", "{{.Id}}", coordination.image]);
  if (existing) {
    assert(
      existing.Image === imageId,
      "This build ID already identifies a different image; publish a new release identity.",
    );
    assert(
      existing.Config.Labels["io.pleey.coordination.build-id"] === buildId &&
        existing.Config.Labels["io.pleey.coordination.deployment"] === deploymentName,
      "Coordination container identity mismatch.",
    );
    if (!existing.State.Running) await docker(["start", existing.Id]);
  } else {
    await compose([
      "run",
      "--no-deps",
      "--detach",
      "--name",
      name,
      "--label",
      `io.pleey.coordination.build-id=${buildId}`,
      "--label",
      `io.pleey.coordination.deployment=${deploymentName}`,
      "backend-coordination",
    ]);
  }
  await retry(async (signal) => {
    const deployment = JSON.parse(await describeDeployment(signal));
    if (deployment.routingConfig.currentVersionBuildID === buildId) return;
    // Keep the native poller and missing-task-queue protections enabled.
    await compose(
      [
        "run",
        "--rm",
        "--no-deps",
        "--entrypoint",
        "sh",
        "temporal-namespace",
        "/pleey/cli.sh",
        "--command-timeout",
        "10s",
        "worker",
        "deployment",
        "set-current-version",
        "--deployment-name",
        deploymentName,
        "--build-id",
        buildId,
        "--yes",
      ],
      { signal },
    );
  });
  const deadline = Date.now() + 900000;
  while (await retireVersions(deadline - Date.now())) {
    await delay(5000, undefined, { signal: stopping.signal });
  }
}

try {
  if (!locked) {
    const directory = resolve(stateDirectory);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    // A native OS lock serializes release/count commands, including across interrupted CLI invocations.
    const child = await execute(
      "flock",
      [
        "--exclusive",
        "--nonblock",
        "--no-fork",
        join(directory, `${project}.lock`),
        process.execPath,
        import.meta.filename,
        "--locked",
        action,
        directory,
        ...options,
      ],
      { encoding: "utf8", maxBuffer: 8 * 1024 * 1024, signal: stopping.signal },
    );
    if (child.stdout) process.stdout.write(child.stdout);
    if (child.stderr) process.stderr.write(child.stderr);
  } else if (action === "realtime") await applyRealtime();
  else if (action === "coordination") await applyCoordination();
  else if (action === "cancel") await retry(cancelDrains);
  else {
    const retained = await retireVersions();
    process.stdout.write(`Required old coordination versions retained: ${retained}\n`);
  }
} catch (error) {
  if (error.stderr) process.stderr.write(error.stderr);
  process.stderr.write(
    "Compose lifecycle operation did not complete. Some changes may already have completed. Rerun the same command to reconcile current containers and durable operations, or cancel retained drains.\n",
  );
  process.exitCode = 1;
}
