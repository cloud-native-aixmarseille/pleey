import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const repository = resolve(import.meta.dirname, "../..");
export function createArchitectureFixture() {
  const root = mkdtempSync(join(tmpdir(), "pleey-architecture-"));
  function write(file: string, value: string) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), value);
  }
  const packages = {
    "application/backend/src/modules/identity": "@pleey/backend-identity",
    "application/backend/src/modules/games": "@pleey/backend-games",
    "application/backend/src/platform/primitives": "@pleey/backend-primitives",
    "application/backend/src/runtimes/http": "@pleey/backend-http",
    "application/backend/src/runtimes/admin": "@pleey/backend-admin",
    "application/upgrade": "@pleey/upgrade",
    "application/frontend": "@pleey/frontend-web",
    "application/domain": "@pleey/domain",
    e2e: "@pleey/e2e",
    ".github/actions/determine-pr-checks": "@pleey/ci-determine-pr-checks",
  };
  for (const [directory, name] of Object.entries(packages)) {
    write(
      `${directory}/package.json`,
      JSON.stringify({
        name,
        exports: {
          "./public": { "pleey-source": "./src/public.ts" },
          "./runtime": { "pleey-source": "./src/exports/runtime.ts" },
          "./domain": { "pleey-source": "./src/exports/domain.ts" },
        },
        dependencies:
          directory === "application/backend/src/runtimes/http" ? { "@pleey/backend-identity": "workspace:*" } : {},
      }),
    );
    write(`${directory}/src/exports/runtime.ts`, "export const value = 1;");
    write(`${directory}/src/public.ts`, "export const value = 1; export type Value = number;");
    write(`${directory}/src/exports/domain.ts`, "export class PrivateRepository {}");
    const link = join(root, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(join(root, directory), link, "dir");
  }
  copyFileSync(join(repository, "dependency-cruiser.config.cjs"), join(root, "dependency-cruiser.config.cjs"));
  write("scripts/shared/backend-workspaces.cjs", "");
  copyFileSync(
    join(repository, "scripts/shared/backend-workspaces.cjs"),
    join(root, "scripts/shared/backend-workspaces.cjs"),
  );
  copyFileSync(join(repository, "biome.json"), join(root, "biome.json"));
  copyFileSync(join(repository, "application/biome-server.json"), join(root, "application/biome-server.json"));
  copyFileSync(
    join(repository, "application/backend/biome-package.json"),
    join(root, "application/backend/biome-package.json"),
  );
  cpSync(join(repository, "application/backend/biome"), join(root, "application/backend/biome"), { recursive: true });
  copyFileSync(
    join(repository, "application/backend/src/modules/identity/biome.json"),
    join(root, "application/backend/src/modules/identity/biome.json"),
  );
  write(
    "tsconfig.architecture.json",
    JSON.stringify({
      compilerOptions: { paths: { "private-backend/*": ["./application/backend/src/modules/identity/src/*"] } },
    }),
  );
  return {
    write,
    close: () => rmSync(root, { recursive: true, force: true }),
    checkExports: () =>
      spawnSync(process.execPath, [join(repository, "scripts/find-unused-exports.mjs"), join(root, "exports-check")], {
        encoding: "utf8",
        timeout: 10_000,
      }),
    checkTestOnlyExports: () =>
      spawnSync(
        process.execPath,
        [join(repository, "scripts/check-test-only-exports.mjs"), join(root, "exports-check")],
        { encoding: "utf8", timeout: 10_000 },
      ),
    lintCore: () =>
      spawnSync(
        process.execPath,
        [
          join(repository, "node_modules/@biomejs/biome/bin/biome"),
          "lint",
          "--config-path",
          "biome.json",
          "src/domain",
        ],
        { cwd: join(root, "application/backend/src/modules/identity"), encoding: "utf8", timeout: 10_000 },
      ),
    check: () =>
      spawnSync(
        process.execPath,
        [
          join(repository, "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs"),
          "--config",
          "dependency-cruiser.config.cjs",
          "--output-type",
          "err-long",
          "application",
        ],
        { cwd: root, encoding: "utf8", timeout: 20_000, env: { ...process.env, NO_COLOR: "1" } },
      ),
  };
}
