# ADR 0034: Release complete self-hosted production versions

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-03
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #616](https://github.com/cloud-native-aixmarseille/pleey/pull/616) introduced coordinated images and schema gates. [Subsequent phases](../../plans/0027-0036-architecture-modernization/index.md#phase-validation) extended delivery. [ADR 0044](./0044-isolate-release-migrations-from-serving-code.md) assigns upgrades to the dedicated upgrade image.
- Production scope: [ADR 0043](./0043-require-postgresql-for-production-persistence.md) supersedes the persistent PGlite provisions below. Production requires PostgreSQL.

## Context

Pleey must remain usable throughout modernization, from a small installation to independently scaled services. Each release must include its deployment, migration, recovery and operating instructions. A source change without an installable, recoverable release is incomplete.

## Decision

### Release artifacts

[ADR 0044](./0044-isolate-release-migrations-from-serving-code.md), validated
on 2026-12-05, replaces the historical `backend-migrate` artifact named below
with `upgrade`, assembled from `@pleey/upgrade` at
`application/upgrade/`. Phase 03 updates all active release/image references
without publishing compatibility aliases. Preserve the same Pleey release
version, immutable manifest, native-architecture qualification and recovery
artifacts; the earlier artifact choices below record their introducing phases.

Deliver the [six-phase plan](../../plans/0027-0036-architecture-modernization/phase-map.md) as complete production releases. Replace superseded implementations in the phase that introduces their replacement. Do not defer a release's working dependencies to a later phase or retain permanent parallel implementations.

Keep the existing application roots and one pnpm workspace with a frozen lockfile. Build once and promote the same image digests. Publish a release manifest identifying the source/release, schema requirements, role images, entrypoints and compatible identity, management, gameplay and job contracts.

Use separate production images per role, built from the reusable role packages and common serving startup selected in [ADR 0039](./0039-separate-management-and-game-runtimes-in-one-workspace.md#workspace-packages-and-entrypoints) and [ADR 0042 B08](./0042-review-backend-feature-and-runtime-boundaries.md#b08-process-topology-and-startup-composition-validated-2026-12-02). [ADR 0042 B09](./0042-review-backend-feature-and-runtime-boundaries.md#b09-common-bootstrap-and-image-recipes-validated-2026-12-02), validated on 2026-12-02, assigns startup to `@pleey/backend-bootstrap` and dependency manifests/thin assembly entrypoints to private backend image projects under `docker/images/<image>/`, packaged through native `pnpm deploy --prod`. Include `backend-bundle`, containing HTTP/realtime/ordinary-worker modules for qualified single-process deployments, and dedicated migration/admin maintenance images. No dedicated combined application package is required. Introduce images when their roles become necessary: HTTP/web and migration in Phase 01; ordinary jobs, administration, realtime and `backend-bundle` in Phase 02; processing dependencies in Phase 03; and distributed coordination and fleet control in Phase 04. Optional capabilities control deployment, not forks of business code. [ADR 0042 B10](./0042-review-backend-feature-and-runtime-boundaries.md#b10-docker-image-and-compose-ownership-validated-2026-12-02) separates image build assets under `docker/images/` from Compose definitions and mounted service configuration under `docker/compose/`; Helm consumes the same published application images.

Retain the role-aligned image repository names selected in P01-I on 2026-11-30. Publish under `ghcr.io/cloud-native-aixmarseille/pleey/`: `backend-http`, `frontend-web`, `backend-migrate` and subsequent `backend-<role>` images. B09 adds the `backend-bundle` artifact and distinguishes private image-project names such as `@pleey/image-backend-http` from reusable role-package names. Phase 01 replaces active publishing and deployment references to `backend`/`frontend`; historical images remain available for recovery, without publishing new compatibility aliases. Shared libraries and test/CI packages have no standalone production image. Image repository renaming does not require renaming existing Kubernetes resources or persistent data.

Use one Pleey release version for its role images and publish `release-manifest.json` as a release asset, validated in P01-R on 2026-11-30. Record a manifest-format version, Pleey version, source revision, role image references by immutable digest, supported application-schema bounds and the contract versions introduced by that phase. Generate it from the tested release candidates; Compose and Helm consume the same artifact identities. Keep this release description separate from installation capability settings. Native dependency products keep their own versions and schema tooling. The existing dedicated migration and failure/recovery policies below remain mandatory.

| Component              | Selected support policy                                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Node.js                | Latest stable, including Current; exclude prereleases and pin the qualified version consistently across development, CI and images |
| Node image base        | Docker Hardened Images Community, Debian/glibc variants; development stages for building and minimal runtime stages                |
| CPU architectures      | Linux AMD64 and ARM64 for all published roles, maintenance tools and PGlite                                                        |
| Kubernetes             | Latest stable minor and a qualified current patch per Pleey release                                                                |
| Application PostgreSQL | Latest stable major and qualified patch under [ADR 0038](./0038-assess-embedded-and-server-database-backends.md)                   |

A dependency conflict with these policies requires review, not an undocumented downgrade. A Pleey upgrade may require upgrading its host runtime or Kubernetes cluster. Pin actual compatible versions during release qualification; these policies are not claims that every upstream combination works.

Maintainer builds authenticate when pulling from `dhi.io`; publish complete public Pleey images so installations need no Docker account or upstream pull credentials. Paid image customization is not required. Verify upstream signatures and supply-chain metadata, and publish appropriate metadata for the resulting Pleey images. Base-image evidence does not establish application security or zero vulnerabilities.

Run as non-root with a read-only root filesystem, dropped capabilities, appropriate seccomp settings and explicit writable volumes. Qualify certificates and native dependencies on both architectures. Include processing binaries only in roles that use them, and avoid assuming that a shell or the `curl` command is available in minimal images. Emulated builds alone do not prove native runtime behavior or capacity.

### Compose and Helm

On 2026-12-01 the owner requested a chart rebuild from scratch. [ADR 0041](./0041-rebuild-helm-delivery-with-explicit-ownership.md) records the verified audit and the chart choices owner validated on 2026-12-01. Phase 01 delivers the replacement for the current product; subsequent phases extend its complete foundation. This preserves the release/data requirements below and does not imply approval of every new chart setting or tool.

Provide a production Compose definition separate from development. Use built images, durable volumes, explicit secrets, health checks and one public HTTPS origin. Development mail capture, seed passwords and hot reload do not belong in production defaults.

On 2026-12-15 the packaged Compose gateway redirected HTTP requests to its
internal TLS port 8443 for public ports 443 and 18443. Both Compose modes
use the same [Traefik redirect](https://doc.traefik.io/traefik/v3.8/reference/routing-configuration/http/middlewares/redirectregex/)
to preserve the path and query on the configured public origin. This keeps
the public address independent of container listeners and host port bindings.

Compose and Helm implement the same [capability configuration](./0037-separate-product-capabilities-from-deployment-profiles.md). A useful installation without optional services is a release requirement. PostgreSQL permits independent role replicas; PGlite requires one exclusive database owner and the combined backend process.

Use Gateway API with Traefik as the reference Kubernetes routing integration. Phase 01 replaces Pleey-owned Ingress routing while preserving the current HTTP, GraphQL and Socket.IO behavior until its replacing phase. Reuse compatible cluster-owned controllers, Gateways and certificates; remove only obsolete Pleey-owned resources. Document controller/CRD prerequisites, versions and responsibility for provisioning them. Phase 04 adds the per-worker routing and lifecycle integration in [ADRs 0031](./0031-use-colyseus-for-authoritative-gameplay.md#coordination-and-routing) and [0035](./0035-operate-game-workers-with-safe-drain-and-recovery.md).

### Migration ownership

Follow [ADR 0044](./0044-isolate-release-migrations-from-serving-code.md) for
the validated release-upgrade owner and activation contract. The dedicated task
now targets the `upgrade` executable, covering required schema, data and file
conversions before activation. Historical conversion does not run in serving
startup or ordinary workers. Native library-owned schema tooling and the
deployment serialization/recovery requirements below still apply.

Use a dedicated migration task in Compose and a dedicated Job in Kubernetes for both PostgreSQL and PGlite. Package it with the matching release. Generate and review application SQL before release; do not synchronize production schemas directly from code or migrate from every application replica's startup.

Apply checked SQL with the qualified native Drizzle migration tools: `drizzle-kit migrate` for PostgreSQL and the PGlite-compatible migrator for the same application migration set. One logical migration owner reconciles retries through migration history and prevents overlapping attempts. Application startup checks prepared-schema compatibility; an incomplete migration cannot activate an incompatible release.

For PGlite:

1. Stop the backend and verify that it has released the persistent database.
2. Give the migration task exclusive access to that storage.
3. Apply pending migrations, close the client and release ownership.
4. Start the compatible backend only after successful completion.

A failed task leaves the backend stopped and its data available for diagnosis and retry. Fresh installs provision persistent storage before migration. A migration task starts no HTTP, realtime or job consumers. A Kubernetes Job or Compose dependency declaration alone does not prove exclusive storage ownership. Qualify the corresponding exclusive-access procedure for administrator maintenance commands as well.

Drizzle owns the application schema. pg-boss and Temporal retain their native schema tools, coordinated by the release process when those services are introduced. Preserve migration provenance during the Prisma-to-Drizzle cutover without retaining a second active ORM or migration owner.

### Upgrade and recovery

Compatible PostgreSQL deployments may roll independently scaled roles with sufficient capacity. From Phase 04, realtime replacement uses automatic safe handover. PGlite replacement accepts an interruption and never overlaps independent owners of its database directory.

Incompatible schema, protocol or reconstruction changes use declared maintenance. Preserve stored data and accepted work; do not promise uninterrupted games across incompatible releases. Roll back artifacts only when they remain compatible with current data and execution state. Prefer a forward fix after new writes. Restoring an earlier database requires an explicit recovery-point decision, not an automatic response that silently erases accepted work.

Back up and rehearse restoration of every store introduced by the release, including application/job state, referenced objects and unfinished inputs, and Temporal state when enabled. Apply [ADR 0035's restored-authority rules](./0035-operate-game-workers-with-safe-drain-and-recovery.md#backup-and-restoration). Installation guidance must state maintenance requirements, data ownership and the tested recovery procedure.

## Consequences

Separate role images and strict current-version support increase release qualification work but give installations independent deployment controls and consistent artifacts. Hardened images reduce available runtime tooling, so health and lifecycle commands must be bundled deliberately. PGlite keeps infrastructure small at the cost of coordinated interruptions for migration and maintenance.

## Derived-image security updates (2026-12-04)

The qualified DHI Node 26.14.0 Debian runtime still contains OpenSSL
`3.5.9-1~deb13u1+dhi2`. Native AMD64 and ARM64 scans identify
CVE-2026-107494 and CVE-2026-124709. The authenticated DHI runtime tag has no
newer digest at this review; the signed Debian security repository supplies
`3.5.10-1~deb13u1` for both affected binary packages.

Keep the selected minimal DHI runtime and apply those explicit Debian security
package updates in the derived Pleey images. Export complete package files,
copyright notices and installed-package records from the build stage; replace
the corresponding consolidated and per-package runtime metadata together.
Preserve unrelated hardened libraries. This does not install a runtime shell or
package manager, change the Node release, or waive vulnerability findings.

Prefer a patched upstream DHI base when available and remove a derived update
once it is redundant. Until then Pleey owns qualification of the resulting
images through native AMD64/ARM64 scans, TLS/native dependency tests and the
existing deployment scenarios. Docker documents this shared responsibility in
[DHI patching](https://docs.docker.com/dhi/explore/responsibility/).

## Vendor security updates (2026-12-12)

The refreshed DHI Node 26.14.0 runtime includes glibc
`2.41-12+deb13u6+dhi0` and OpenSSL `3.5.10-1~deb13u1+dhi0` on AMD64 and ARM64.
Advance the runtime and development digest pins together. This supersedes the
derived OpenSSL update above: remove its package-copy helper and preserve the
vendor's native libraries and package inventory. Node's version is unchanged.

The earlier runtime's glibc triggered CVE-2026-136270 in the candidate scan;
the [Debian security record](https://security-tracker.debian.org/tracker/CVE-2026-136270)
identifies the fixed revision. Both architecture inventories were inspected;
the resulting Pleey images still require their native scans and runtime checks.
No finding is waived by updating the base.

The fleet-control candidate also reported CVE-2026-78661 in the upstream
Compose binary's `golang.org/x/net` dependency. Use Docker's DHI Debian CLI
artifact for the copied Docker/Compose binaries and retain its bundled license
notices. The inspected Docker 29.10.2 artifact includes Compose 5.8.1 rebuilt with
`golang.org/x/net` 0.62.0, the fixed version in the
[Go advisory](https://pkg.go.dev/vuln/GO-2026-6860). This keeps the existing CLI
integration and builder credentials; it adds no service or custom vendor build.
See the [vendor image guide](https://hub.docker.com/hardened-images/catalog/dhi/docker/guides).
Requalify native loading, image scans and Compose lifecycle behavior.

## Compose security rebuild (2026-12-16)

Refresh the digest of the DHI Debian CLI image used by fleet control and
development. Docker 29.10.2 and Compose 5.8.1 stay unchanged. The earlier
Compose build triggered [CVE-2026-97044](https://pkg.go.dev/vuln/GO-2026-7051)
and [CVE-2026-97047](https://pkg.go.dev/vuln/GO-2026-7052) in
[both native CI jobs](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/49749253975).

The rebuilt Compose plugin uses `golang.org/x/net` 0.64.0 on AMD64 and ARM64.
With the same vulnerability database, Trivy 0.70.0 reproduced the two high
findings on both earlier plugins and found no fixable high or critical
issues in either refreshed CLI and plugin pair. The two AMD64 builds rendered
identical base and distributed Compose configurations. Keep the existing
full-image scans and lifecycle tests on both architectures.

## Native runtime packaging (2026-12-12)

The Temporal TypeScript package includes both its prebuilt bridge and the complete
upstream Rust development workspace. Candidate scans reported CVE-2026-18140 in
that workspace's optional S3 driver dependency. The bridge's own `Cargo.lock`
does not contain `aws-smithy-json`; the nested workspace lockfile does. The same
distinction was verified in the published 1.27.0 and 1.28.0 packages. See the
[upstream bridge manifest](https://github.com/temporalio/sdk-typescript/blob/v1.27.0/packages/core-bridge/Cargo.toml)
and [advisory](https://github.com/advisories/GHSA-8ffr-xgwf-xj56).

After native `pnpm deploy --prod`, exclude Temporal's build-only source, scripts
and Rust workspace from serving images. Preserve the JavaScript runtime,
prebuilt bridge, its own Cargo manifest/lockfile and upstream license notices.
The full source remains available in the dependency build stage and upstream
package. This narrows the deployed artifact to its runtime dependencies; it does
not replace an affected binary or suppress a scanner rule. Native image checks
must load the bridge and verify the retained notices and inventory on both
architectures. Recheck this packaging boundary when upgrading Temporal.

## Frontend and media proxy runtime (2026-12-17)

Use the Debian 13 [Docker Hardened Image for Nginx](https://hub.docker.com/hardened-images/catalog/dhi/nginx)
for both services. Pin the version and multi-platform digest in the
[Dockerfile](../../../../docker/images/Dockerfile). The existing builder login
covers this image. Installations continue to pull public Pleey images.

The [ARM64 scan](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/50029943983/job/154236564501)
reported CVE-2026-38754 in BusyBox and two related packages. The
[Alpine 3.24 security database](https://secdb.alpinelinux.org/v3.24/main.json)
listed the fix in 1.37.0-r33 while the ARM64 repository still served r32.
Trivy 0.70.0 found no fixable high or critical findings in the selected
Nginx base on either architecture.

The minimal runtime lacks the HTTP client used by Docker, Compose and Helm.
Reuse the native packaging step to include GNU Wget, its required libraries,
package records and notices. Qualify the final image with both Nginx
configurations, the existing HTTP probes and the full vulnerability scans.

## Implementation gates

- Fresh installation, upgrade with representative existing data, migration retry/concurrency/failure, backup and restore in Compose and Helm.
- Native AMD64/ARM64 startup and required dependency behavior for every published image.
- Feature combinations without unused service dependencies, and public image pulls without upstream Docker credentials.
- Schema/protocol compatibility, safe replacement and recovery with the exact published artifacts.
- Documented prerequisites and checks for the selected Node, Kubernetes, database, routing and image versions.

Implementation and qualification are tracked in the [phase plans](../../plans/0027-0036-architecture-modernization/index.md). Phases 01 and 02 have merged; Phase 03 includes the standalone upgrade artifact. Owner validation approves the design; each release must pass these checks with its actual artifacts.

## References

- [Docker Hardened Images](https://docs.docker.com/dhi/)
- [Kubernetes Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/job/)
- [Compose startup ordering](https://docs.docker.com/compose/how-tos/startup-order/)
- [Drizzle migrations](https://orm.drizzle.team/docs/migrations)
