import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const roles = {
  "backend-http": ["/usr/bin/dumb-init", "--", "node", "dist/main.js"],
  "backend-realtime": ["/usr/bin/dumb-init", "--", "node", "dist/main.js"],
  "backend-worker": ["/usr/bin/dumb-init", "--", "node", "dist/main.js"],
  "backend-coordination": ["/usr/bin/dumb-init", "--", "node", "dist/main.js"],
  "backend-fleet-control": ["/usr/bin/dumb-init", "--", "node", "dist/main.js"],
  "backend-bundle": ["/usr/bin/dumb-init", "--", "node", "dist/main.js"],
  upgrade: ["node", "dist/main.js"],
  "backend-admin": ["node", "dist/main.js"],
  "frontend-web": ["nginx", "-g", "daemon off;"],
};

export function readReleaseMigrations(directory) {
  const journal = JSON.parse(readFileSync(join(directory, "meta/_journal.json"), "utf8"));
  return journal.entries.map((entry) => ({
    name: entry.tag,
    createdAt: entry.when,
    checksum: createHash("sha256")
      .update(readFileSync(join(directory, entry.tag + ".sql")))
      .digest("hex"),
  }));
}

export function createReleaseManifest({ metadata, version, revision, repository, migrations }) {
  if (!/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version) || !/^[a-f0-9]{40}$/.test(revision)) {
    throw new Error("A release version and full source revision are required.");
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("An owner/repository source is required.");
  if (!migrations.length || migrations.some((entry) => !entry.name || !/^[a-f0-9]{64}$/.test(entry.checksum))) {
    throw new Error("Checked migration names and SHA-256 checksums are required.");
  }
  const images = {};
  for (const [role, entrypoint] of Object.entries(roles)) {
    const image = metadata[role];
    if (!image || !/^sha256:[a-f0-9]{64}$/.test(image.digest)) throw new Error(`Missing immutable image: ${role}`);
    if (!["linux/amd64", "linux/arm64"].every((platform) => image.platforms?.includes(platform))) {
      throw new Error(`Both supported architectures are required: ${role}`);
    }
    if (
      image.annotations?.["org.opencontainers.image.revision"] !== revision ||
      image.annotations?.["org.opencontainers.image.version"] !== version
    ) {
      throw new Error(`Image source/version mismatch: ${role}`);
    }
    if (
      image.candidate &&
      (image.candidate.source?.revision !== revision || image.candidate.source?.repository !== repository)
    ) {
      throw new Error(`Candidate source mismatch: ${role}`);
    }
    if (
      !/^[a-z0-9.-]+(?::[0-9]+)?$/.test(image.registry) ||
      !/^[a-z0-9._/-]+$/.test(image.repository) ||
      !image.repository.endsWith(`/${role}`)
    ) {
      throw new Error(`Unexpected image repository: ${role}`);
    }
    images[role] = {
      reference: `${image.registry}/${image.repository}@${image.digest}`,
      platforms: ["linux/amd64", "linux/arm64"],
      entrypoint,
    };
  }
  const schemaVersion = migrations.at(-1).name;
  return {
    manifestVersion: 2,
    version,
    source: { repository: `https://github.com/${repository}`, revision },
    images,
    schema: { engine: "drizzle-postgresql", minimum: schemaVersion, maximum: schemaVersion, migrations },
    contracts: { publicRuntimeConfiguration: 1, authentication: "better-auth", party: 2 },
  };
}

export function releaseDeploymentValues(manifest) {
  const image = (role) => {
    const [repository, digest] = manifest.images[role].reference.split("@");
    return { repository, tag: manifest.version, digest };
  };
  const backend = Object.fromEntries(
    Object.keys(manifest.images)
      .filter((role) => role.startsWith("backend-"))
      .map((role) => [role.slice("backend-".length), { image: image(role) }]),
  );
  backend.upgrade = { image: image("upgrade") };
  const frontend = image("frontend-web");
  return {
    helm: { backend: { roles: backend }, "frontend-web": { image: frontend } },
    compose:
      `PLEEY_RELEASE_VERSION=${manifest.version}\n` +
      Object.entries(manifest.images)
        .map(([role, value]) => `PLEEY_${role.toUpperCase().replaceAll("-", "_")}_IMAGE=${value.reference}\n`)
        .join(""),
    chart: [
      ...Object.entries(backend).flatMap(([role, entry]) =>
        Object.entries(entry.image).map(([key, value]) => ({
          file: "charts/backend/values.yaml",
          path: `.roles.${role}.image.${key}`,
          value,
        })),
      ),
      ...Object.entries(frontend).map(([key, value]) => ({
        file: "charts/frontend-web/values.yaml",
        path: `.image.${key}`,
        value,
      })),
    ],
  };
}
