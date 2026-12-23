import { describe, expect, it } from "vitest";
import { createReleaseManifest, releaseDeploymentValues } from "./release-manifest.mjs";

const revision = "a".repeat(40);
const digest = `sha256:${"b".repeat(64)}`;
const input = {
  version: "2.0.0",
  revision,
  repository: "pleey/project",
  migrations: [{ name: "20261201000000_schema", checksum: "c".repeat(64) }],
  metadata: Object.fromEntries(
    [
      "backend-http",
      "backend-realtime",
      "backend-worker",
      "backend-coordination",
      "backend-fleet-control",
      "backend-bundle",
      "upgrade",
      "backend-admin",
      "frontend-web",
    ].map((role) => [
      role,
      {
        registry: "ghcr.io",
        repository: `pleey/project/${role}`,
        digest,
        platforms: ["linux/amd64", "linux/arm64"],
        annotations: { "org.opencontainers.image.revision": revision, "org.opencontainers.image.version": "2.0.0" },
      },
    ]),
  ),
};

describe("coordinated release artifacts", () => {
  it("uses the same immutable identities in the manifest, Compose and Helm", () => {
    // Arrange + Act
    const manifest = createReleaseManifest(input);
    const deployment = releaseDeploymentValues(manifest);
    // Assert
    expect(deployment.compose).toContain(`PLEEY_RELEASE_VERSION=${manifest.version}\n`);
    for (const [role, value] of Object.entries(manifest.images)) {
      expect(deployment.compose).toContain(`=${(value as { reference: string }).reference}\n`);
      const image =
        role === "frontend-web"
          ? deployment.helm["frontend-web"].image
          : deployment.helm.backend.roles[role === "upgrade" ? role : role.slice("backend-".length)].image;
      expect(`${image.repository}@${image.digest}`).toBe((value as { reference: string }).reference);
    }
    expect(manifest.schema.minimum).toBe(manifest.schema.maximum);
    expect(manifest.schema.migrations).toEqual(input.migrations);
  });

  it.each([
    { digest: undefined },
    { platforms: ["linux/amd64"] },
    { annotations: { "org.opencontainers.image.revision": "d".repeat(40) } },
    { candidate: { source: { revision, repository: "unrelated/project" } } },
  ])("refuses incomplete or mismatched release images: %j", (invalid) => {
    // Arrange
    const metadata = { ...input.metadata, "backend-http": { ...input.metadata["backend-http"], ...invalid } };
    // Act + Assert
    expect(() => createReleaseManifest({ ...input, metadata })).toThrow();
  });
});
