import { copyFileSync, globSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const deploymentRoot = process.argv[2];
if (!deploymentRoot) throw new Error("Provide the production deployment directory.");

// Temporal loads its prebuilt bridge, not the vendored Rust development workspace.
// Retain the bridge's own Cargo inventory and all notices from the removed source.
for (const relativePath of globSync(
  "*/node_modules/.pnpm/@temporalio+core-bridge@*/node_modules/@temporalio/core-bridge",
  { cwd: deploymentRoot },
)) {
  const packageRoot = resolve(deploymentRoot, relativePath);
  for (const license of [
    "LICENSE.txt",
    "crates/protos/protos/api_cloud_upstream/LICENSE",
    "crates/protos/protos/api_upstream/LICENSE",
  ]) {
    const target = join(packageRoot, "licenses/sdk-core", license);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(packageRoot, "sdk-core", license), target);
  }
  for (const source of ["bridge-macros", "scripts", "src", "ts", "sdk-core"]) {
    rmSync(join(packageRoot, source), { recursive: true });
  }
}
