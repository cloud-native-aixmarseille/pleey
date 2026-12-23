import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { type Browser, chromium } from "@playwright/test";

/** Use the candidate's browser binary without installing another host browser. */
export class DeployedBrowserFixture {
  private readonly name = `pleey-browser-${randomUUID()}`;
  private exited?: Promise<unknown>;
  private browser?: Browser;

  async open() {
    const project = process.env.COMPOSE_PROJECT_NAME;
    const image = process.env.PLEEY_E2E_IMAGE;
    assert(project?.startsWith("pleey-compose-run-") && image);
    const child = spawn(
      "docker",
      [
        "run",
        "--rm",
        "--name",
        this.name,
        "--label",
        `com.docker.compose.project=${project}`,
        "--network",
        "host",
        "--user",
        "1000:1000",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges:true",
        "--shm-size",
        "256m",
        "--env",
        "TMPDIR=/var/tmp/pleey-browser",
        "--entrypoint",
        "node",
        image,
        "--input-type=module",
        "-e",
        `import { mkdirSync } from 'node:fs';
         import { chromium } from '@playwright/test';
         mkdirSync(process.env.TMPDIR, { recursive: true });
         const server = await chromium.launchServer({ host: '127.0.0.1', port: 0 });
         process.stdout.write(server.wsEndpoint() + '\\n');
         process.once('SIGTERM', () => void server.close());`,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let diagnostic = "";
    child.stderr.on("data", (value: Buffer) => {
      diagnostic = (diagnostic + value.toString()).slice(-4000);
    });
    child.on("error", (error) => {
      diagnostic = error.message;
    });
    this.exited = once(child, "close");
    const lines = createInterface({ input: child.stdout });
    try {
      const endpoint = await Promise.race([
        once(lines, "line", { signal: AbortSignal.timeout(30000) }).then(([line]) => String(line)),
        this.exited.then(() => {
          throw new Error(`Qualification browser stopped: ${diagnostic}`);
        }),
      ]);
      assert.match(endpoint, /^ws:\/\/127\.0\.0\.1:\d+\//);
      this.browser = await chromium.connect(endpoint, { timeout: 10000 });
      return this.browser;
    } finally {
      lines.close();
    }
  }

  async close() {
    try {
      await this.browser?.close();
    } finally {
      if (this.exited) {
        await promisify(execFile)("docker", ["rm", "--force", this.name], { timeout: 15000 });
        await this.exited;
      }
    }
  }
}
