import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const backendRoot = resolve(import.meta.dirname, "../application/backend/src");
const destination = join(backendRoot, "runtimes/http/dist/i18n");
const owners = [
  ...readdirSync(join(backendRoot, "modules")).map((name) => join(backendRoot, "modules", name)),
  join(backendRoot, "platform/primitives"),
];
const assets = new Map();
for (const owner of owners) {
  const manifest = JSON.parse(readFileSync(join(owner, "package.json"), "utf8"));
  for (const [entry, source] of Object.entries(manifest.exports)) {
    if (!entry.startsWith("./i18n/") || typeof source !== "string") continue;
    const relative = entry.slice("./i18n/".length);
    if (assets.has(relative)) throw new Error(`Duplicate backend translation asset: ${relative}`);
    assets.set(relative, join(owner, source));
  }
}
rmSync(destination, { recursive: true, force: true });
for (const [relative, source] of assets) {
  const target = join(destination, relative);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
}
