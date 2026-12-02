import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createReleaseManifest, readReleaseMigrations, releaseDeploymentValues } from "./release-manifest.mjs";

const { values } = parseArgs({
  options: Object.fromEntries(
    ["metadata", "version", "revision", "repository", "output"].map((name) => [name, { type: "string" }]),
  ),
});
if (Object.values(values).length !== 5)
  throw new Error("Provide --metadata, --version, --revision, --repository and --output.");
const manifest = createReleaseManifest({
  metadata: JSON.parse(readFileSync(values.metadata, "utf8")),
  version: values.version,
  revision: values.revision,
  repository: values.repository,
  migrations: readReleaseMigrations("application/backend/src/platform/database/prisma/migrations"),
});
const deployment = releaseDeploymentValues(manifest);
mkdirSync(values.output, { recursive: true });
for (const [name, contents] of Object.entries({
  "release-manifest.json": manifest,
  "helm-images.json": deployment.helm,
  "chart-image-values.json": deployment.chart,
}))
  writeFileSync(join(values.output, name), JSON.stringify(contents, null, 2) + "\n");
writeFileSync(join(values.output, "compose.images.env"), deployment.compose);
