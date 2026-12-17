import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("retries a failed Temporal read and keeps a coordination worker that is still draining", ({ onTestFinished }) => {
  // Arrange
  const directory = mkdtempSync(join(tmpdir(), "pleey-retire-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const services = {
    "backend-realtime": { environment: { PLEEY_CAPABILITY_DISTRIBUTED_PARTIES: "true" } },
    "backend-coordination": { environment: { TEMPORAL_DEPLOYMENT_NAME: "release", TEMPORAL_WORKER_BUILD_ID: "new" } },
  };
  const deployment = {
    routingConfig: { currentVersionBuildID: "new" },
    versionSummaries: [{ BuildID: "old", drainageStatus: "draining" }],
  };
  const labels = { "io.pleey.coordination.deployment": "release", "io.pleey.coordination.build-id": "old" };
  writeFileSync(
    join(directory, "docker"),
    `#!/bin/sh
case "$*" in
  compose*"config --format json") echo '${JSON.stringify({ name: "test", services })}' ;;
  compose*"worker deployment describe --name release")
    if [ ! -f failed ]; then
      : > failed
      echo "context deadline exceeded" >&2
      exit 1
    fi
    echo '${JSON.stringify(deployment)}' ;;
  ps*) echo worker ;;
  "inspect worker") echo '${JSON.stringify([{ Id: "worker", Config: { Labels: labels } }])}' ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o700 },
  );

  // Act
  const output = execFileSync(
    process.execPath,
    [resolve("docker/compose/distributed.mjs"), "--locked", "retire", directory, "-f", "compose.yaml"],
    { cwd: directory, env: { PATH: directory }, encoding: "utf8", stdio: "pipe", timeout: 5000 },
  );

  // Assert
  expect(output.trim()).toBe("Required old coordination versions retained: 1");
});
