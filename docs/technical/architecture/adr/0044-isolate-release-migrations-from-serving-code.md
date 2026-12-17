# ADR 0044: Isolate release migrations from serving code

- Status: Accepted
- Proposed date: 2026-12-05
- Accepted date: 2026-12-07
- Owner direction: A breaking release with historical compatibility and conversion code isolated in a dedicated package, requested on 2026-12-05.
- Owner validation: Revised P03-M validated on 2026-12-05: `@pleey/upgrade` at `application/upgrade/`, its dedicated `upgrade` image and the upgrade execution/storage contract below.
- Implementation: [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633) delivered the dedicated `@pleey/upgrade` package and image.
- Supersedes: ADR 0042 B04's migration-history placement and B15's migration-runtime ownership, ADRs 0034/0039's `backend-migrate` package/image selection, and Phase 03's ordinary-worker execution of historical media conversion. Current schema/client ownership and the dedicated deployment gate remain in force.

- Responsibility refinement: [ADR 0045](./0045-enforce-business-rule-ownership.md) records the owner's 2026-12-06 enforcement request for business rules, including atomic adapters and release upgrades.

## Context

The existing `@pleey/backend-migrate` package and image already provide a
separate deployment command, but historical behavior is spread across packages:

- `platform/database` contains Prisma history adoption, old SQL assets and
  Drizzle migration execution alongside the current database client and schema.
- `modules/identity` contains imported-account initialization.
- `modules/media` contains the old stored-media conversion contract and
  implementation; `runtimes/worker` registers its recurring consumers.
- Party content and delivery readers accept both current and old media
  references. Moving only the conversion classes would leave this compatibility
  behavior in normal application execution.

The owner accepts a breaking release and wants current application code to
support only the current data representation. This changes code ownership and
upgrade execution; existing accounts, authored content, scores, played history
and reachable files must still be preserved.

## Decision Drivers

- One release-upgrade owner, with no second framework or permanent upgrade service.
- No historical converters or old-format readers in serving artifacts.
- Restartable upgrades, verified output and explicit activation gates.
- Native Drizzle history and the existing Compose/Helm delivery contract.
- Preserve optional capabilities and current backup/restore behavior.

## Considered Options

### Option 1: Consolidate in the existing migration package

Make `@pleey/backend-migrate`, at
`application/backend/src/runtimes/migrate/`, the sole release-migration owner.
Keep its existing image and deployment task. Move historical assets,
converters and their tests there; remove their ordinary-worker registration.
This uses the existing package and deployment boundary.
Its name and location describe a backend runtime even when an upgrade spans
database, file storage and installation configuration.

### Option 2: Add a separate migration library and retain the runtime wrapper

A new package could own historical conversions while `backend-migrate`
remains its executable wrapper. There is currently only one production caller;
the additional public interface, manifest and dependency boundary would not
isolate serving code more than option 1.

### Option 3: Replace the migration runtime with a standalone upgrade package

Create `@pleey/upgrade` at `application/upgrade/`, alongside the backend,
frontend and shared domain packages. It replaces `@pleey/backend-migrate`
as the single release-transition owner and executable. Its dedicated
`upgrade` image replaces `backend-migrate`; it is not an additional service
or migration library hidden behind the former executable.

The name covers database changes, data conversions, file/reference transitions
and explicit installation-configuration conversions. Reuse the existing
deployment gate and native tools, while updating package discovery, artifact
selection and deployment references for the new boundary.

## Decision

Select option 3, owner validated in P03-M. This is the implementation contract;
the qualification record below distinguishes completed checks from release gates.

### Package ownership

`@pleey/upgrade` is one independent workspace package at
`application/upgrade/`, with its own manifest, source, tests and build output.
The `application/` directory remains a grouping directory. The dedicated image
entrypoint is assembled under `docker/images/upgrade/`, outside application
logic, following the existing image-recipe boundary.

The package owns the native SQL journal/snapshots, previous migration
provenance, supported source-schema checks, historical account/media converters
and durable conversion checkpoints. All release-specific persistent-state
conversion belongs here, including explicit stored-configuration transformations
when a supported release requires them. Keep conversions grouped by the data
transition they implement, with declared source/target schema requirements.
Preserve existing published SQL bytes and checksums; moving assets does not
authorize rewriting migration history.

Keep upgrade ordering, preconditions and completion rules in application code;
database/file operations use explicit adapters, with the CLI in presentation.
Reuse native Drizzle migrations and existing storage contracts. Do not introduce
a plugin framework or duplicate current business behavior. Historical source
representations stay owned by the upgrade package, rather than extending the
current application model to understand every previous release.

Ship the upgrade artifact with the same Pleey release version and immutable
release manifest as the serving images. It must identify supported source
states, reject unknown ones and resume interrupted work without silently
choosing a different release.

`backend-database` retains current schema types, clients, connection ownership
and readiness checks. Generate the expected schema/checksum metadata from the
same migration source during the build. Serving images use that small contract,
not the historical SQL or executable upgrade package. Readiness must still
reject an incompatible, unknown or unfinished database.

Current queue definitions and current restore invalidation are not historical
conversion behavior. Keep them with their current owner under descriptive
deployment/maintenance exports. The migration command composes them without
starting ordinary consumers or importing another runtime's startup code.

Enforce the production dependency direction in architecture lint: backend,
frontend and shared-domain packages cannot import `@pleey/upgrade`, directly
or transitively. The upgrade package may consume explicit reusable current
contracts and adapters without importing serving runtime entrypoints.
Migration-specific fixtures and integration tests belong with the upgrade
package. Generic current database fixtures must not create a production
dependency on it.

Fresh installation, upgrade status and the existing explicit restore
finalization remain available through this same executable owner. Regular
business imports, ordinary job retries and current cleanup remain application
behavior. Helm/Compose own deployment resources; the upgrade package does not
become a cluster manager, mutate unmanaged installations or install a second
copy of Pleey. Breaking API changes that require consumer action still need
release guidance; the package cannot automatically update external clients.

### Upgrade execution

1. Back up the database and referenced file storage together. For incompatible
   upgrades, stop existing application writers under declared maintenance;
   checking the new version's readiness does not stop old processes.
2. Run the release's `upgrade` image as the bounded command/Job replacing the
   former migration entrypoint.
   Verify the source and preserve exclusive migration execution. A fresh
   database skips old-data conversions.
3. Apply native schema changes and required data conversions in a recorded,
   restartable order. Verify copied files before publishing references.
   Conversion failures retain recoverable source data and keep activation
   blocked; they cannot be silently marked complete or skipped.
4. Verify the final current representation, initialize native queues and commit
   the readiness marker only after all required steps succeed. Start the new
   application after this gate passes.

No background migration consumer remains in ordinary worker composition.
Existing played media references are converted as a representation change,
preserving their content, identifiers, answers and scoring semantics. Current
readers accept only the resulting representation. Old-only schema fields are
removed from the current model after their data is accounted for.

Existing media needs an explicit durable destination for conversion. Both
supported S3-compatible and persistent-filesystem storage remain eligible.
If required storage is absent, fail preflight before modifying the installation
and report what is missing. Do not silently drop media or introduce a fallback
reader. This also applies when upgrading an installation with stored media but
with media delivery disabled. Fresh installations without media/imports retain
their no-storage requirement.

This decision does not redesign generated avatars: their current database
storage remains supported. Audit actual readers/writers before classifying a
table as obsolete; the existing binary-media table also holds current avatars.
Historical question/theme references must no longer affect avatar cleanup.

Keep current restore proof invalidation, installation-epoch rotation and
pending-job reconciliation. Application image rollback does not undo committed
database/file conversion; restoration requires the matching recovery set.

## Consequences

### Positive

- Current business code and serving images carry only current behavior.
- Historical mappings, fixtures and recovery logic have one explicit owner.
- One package owns release-wide transitions across database, files and configuration.
- The existing deployment lifecycle is reused, with one replacement image/Job.

### Negative

- Incompatible upgrades require a maintenance window covering data conversion.
- Upgrade duration depends on data volume and storage performance.
- Old media requires a durable destination even if delivery is disabled.
- Build and release tooling must generate and verify the serving schema contract.
- Package discovery, architecture checks and deployment artifact references change
  together; the old executable/package is removed without a compatibility alias.

### Follow-Up

- Implement the validated P03-M boundary in Phase 03; subsequent phases use
  the same upgrade owner for their release transitions.
- Replace `backend-migrate` with `@pleey/upgrade`, move historical code/assets
  and remove serving fallbacks in the same change. Update image/release/CI and
  Compose/Helm references together, without retaining a second migration owner.
- Reuse existing provenance, serialization, interruption, rerun, account,
  media-preservation and restore tests at their new owner. Add coverage only
  where the changed activation/storage contract exposes a gap.
- Verify fresh installation without storage, interrupted conversion, successful
  conversion on both storage providers, and rejection of unfinished upgrades.
- Requalify architecture checks, actual production image contents and the
  Compose/Helm upgrade and restore paths before claiming this boundary complete.

## Implementation qualification, 2026-12-05

The extraction removes the previous package/image, historical worker consumers,
old-format readers and obsolete current-schema fields. All 34 previous SQL and
snapshot assets retain their original bytes; the native journal only appends
`0014_release_upgrade_boundary`. The current database package carries generated
readiness metadata and a native-exported current test schema, without importing
upgrade code.

The local workspace run passed 2,084 tests with 16 opt-in cases skipped. Its
16 upgrade cases passed in 8.75 seconds using PostgreSQL, private SeaweedFS and
the retained in-memory authentication fixture. These exercise source provenance,
missing/unavailable storage before mutation, interrupted conversion, rerun,
imported-account recovery and retained media. A pending-replacement regression
was reproduced before the fix: conversion must retain the last usable media
without replacing the newer submission's identity. Workspace lint, type and
dependency checks passed after formatting corrections.

Native AMD64 image checks verified the upgrade's processing dependencies and
the absence of upgrade code/history from serving artifacts. Compose browser
journeys passed with S3 in 26 seconds and filesystem storage in 26.2 seconds;
guide capture passed in 49 seconds. The final chart passed fourteen deterministic
render scenarios, including storage needed only by the upgrade Job and narrow
Secret projection. The new Secret assertion fails against the earlier chart
that also projected unrelated telemetry credentials.

The isolated Kubernetes run passed fresh installation, browser delivery,
network isolation, storage replacement, native migration serialization/failure,
explicit retry, coordinated restore and retained reinstall. The previous-chart
upgrade preserved original database/PVC ownership, users, parties, scores and
provenance. With media/import capabilities disabled, the upgrade converted a
retained PNG to WebP; a separate Job verified the published bytes and checksum
in private S3 storage. Manifest validation passed with 1,185 security checks and
five existing declared skips. Task-owned databases, storage containers and the
Kind cluster were removed after qualification.

Final artifact qualification, including ARM64 and the mixed-load gate, remains
tracked on [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633).
Earlier Phase 03 CI runs predate this extraction and do not qualify its images.

## Queue schema upgrade (2026-12-17)

The approved [pg-boss 12.42 migration](https://github.com/timgit/pg-boss/releases/tag/12.42.0)
raises the native schema from 48 to 49. Pleey roles using 12.40.1 with
`migrate: false` cannot restart on schema 49. Follow [maintenance and recovery](../../deployment/recovery.md#upgrade-failure)
for the cutover and rollback.

On PostgreSQL 19, an upgrade immediately after a migration check left the
group fetch index pending after the deployment process exited. Only
`@pleey/upgrade` enables [native queue migrations](https://pgboss.io/api/constructor#migrate).
It waits for pg-boss to finish its background commands before activation.
The production command preserved a queued job from 12.40.1, completed the
index build under 12.42.1 and succeeded on a second deployment. Restoring
the pre-upgrade dump into a separate database let a 12.40.1 worker with
migrations disabled fetch and complete the original job on schema 48.
