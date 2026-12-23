import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readUsageModel, repositoryRoot } from "./usage-reference-model.mjs";

const captureInputs = [
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "e2e/tests/usage/guides.spec.ts",
  "e2e/usage.config.ts",
  "e2e/playwright.config.ts",
  "application/upgrade/development/seed.ts",
];

export function usageScreenshotSourceHash(root = repositoryRoot, model = readUsageModel(root)) {
  const hash = createHash("sha256").update(JSON.stringify(model)).update("\0");
  for (const file of captureInputs)
    hash
      .update(file)
      .update("\0")
      .update(fs.readFileSync(path.join(root, file)))
      .update("\0");
  return hash.digest("hex");
}

export function checkUsageScreenshots(root = repositoryRoot, model = readUsageModel(root)) {
  const assets = path.join(root, "docs/usage/assets");
  const manifest = JSON.parse(fs.readFileSync(path.join(assets, "manifest.json"), "utf8"));
  if (manifest.sourceHash !== usageScreenshotSourceHash(root, model))
    throw new Error("Screenshot inputs changed. Run ./scripts/run-usage-docs.sh capture.");
  const expected = model.guides
    .flatMap((guide) =>
      guide.steps.flatMap((step) => ["en", "fr"].map((locale) => `${guide.id}-${step.anchor}-${locale}.png`)),
    )
    .sort();
  if (JSON.stringify(Object.keys(manifest.screenshots).sort()) !== JSON.stringify(expected))
    throw new Error("Screenshot manifest does not match the guide inventory.");
  for (const file of expected) {
    const bytes = fs.readFileSync(path.join(assets, file));
    if (
      bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      createHash("sha256").update(bytes).digest("hex") !== manifest.screenshots[file]
    )
      throw new Error(`Screenshot changed outside capture: ${file}`);
  }
}
