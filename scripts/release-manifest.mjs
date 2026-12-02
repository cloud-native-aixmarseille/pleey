import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const roles = {
  "backend-http": ["/usr/bin/dumb-init", "--", "node", "dist/main.js"],
  "backend-migrate": ["node", "dist/main.js"],
  "frontend-web": ["nginx", "-g", "daemon off;"],
};

export function readReleaseMigrations(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      checksum: createHash("sha256")
        .update(readFileSync(join(directory, entry.name, "migration.sql")))
        .digest("hex"),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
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
    manifestVersion: 1,
    version,
    source: { repository: `https://github.com/${repository}`, revision },
    images,
    schema: { engine: "prisma", minimum: schemaVersion, maximum: schemaVersion, migrations },
    contracts: { publicRuntimeConfiguration: 1 },
  };
}

export function releaseDeploymentValues(manifest) {
  const image = (role) => {
    const [repository, digest] = manifest.images[role].reference.split("@");
    return { repository, tag: manifest.version, digest };
  };
  const http = image("backend-http");
  const migrate = image("backend-migrate");
  const frontend = image("frontend-web");
  return {
    helm: {
      backend: { roles: { http: { image: http }, migrate: { image: migrate } } },
      "frontend-web": { image: frontend },
    },
    compose: Object.entries(manifest.images)
      .map(([role, value]) => `PLEEY_${role.toUpperCase().replaceAll("-", "_")}_IMAGE=${value.reference}\n`)
      .join(""),
    chart: [
      ...Object.entries(http).map(([key, value]) => ({
        file: "charts/backend/values.yaml",
        path: `.roles.http.image.${key}`,
        value,
      })),
      ...Object.entries(migrate).map(([key, value]) => ({
        file: "charts/backend/values.yaml",
        path: `.roles.migrate.image.${key}`,
        value,
      })),
      ...Object.entries(frontend).map(([key, value]) => ({
        file: "charts/frontend-web/values.yaml",
        path: `.image.${key}`,
        value,
      })),
    ],
  };
}
