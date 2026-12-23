# Architecture modernization

Apply [business module ownership](../../development/index.md#business-module-ownership) and [ADR 0046](../../architecture/adr/0046-enforce-business-module-ownership.md): owners supply atomic operations and plain requirements; shared pipelines do not implement peer rules.

All six implementation PRs merged by 2026-12-15. The [ADR registry](../../architecture/adr/index.md#registry) records adoption. The owner validated ADRs 0028-0039 and the revised [six-phase sequence](../../architecture/adr/0040-sequence-complete-modernization-cutovers.md) on 2026-11-30 and completed the detailed reviews on 2026-12-01.

Each phase has one implementation PR. The [phase map](phase-map.md) summarizes dependencies and ownership. The [phase records](#phase-validation) link the merged revisions and their PR checks.

## Phase files

| Phase | Complete PR outcome                                                          | Implementation plan                                                                |
| ----- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 01    | Reproducible workspace and production delivery of the current product        | [Workspace and production delivery](phase-01-workspace-and-production-delivery.md) |
| 02    | One coordinated persistence, identity and durable single-worker game cutover | [Core runtime cutover](phase-02-core-runtime-cutover.md)                           |
| 03    | Durable processing and uniform file storage                                  | [Media, imports and storage](phase-03-media-imports-and-storage.md)                |
| 04    | Complete distributed gameplay, routing, handover and fleet lifecycle         | [Distributed parties and handover](phase-04-distributed-parties-and-handover.md)   |
| 05    | Optional ordinary-worker autoscaling and sustained operational evidence      | [Autoscaling and operations](phase-05-autoscaling-and-operations.md)               |
| 06    | Optional installation of the same online application                         | [Optional installation](phase-06-optional-installation.md)                         |

The core runtime and distributed cutovers used larger PRs to avoid building temporary adapters. Later phases extended the same contracts.

## Phase validation

On 2026-12-05 the owner validated P03-M in
[ADR 0044](../../architecture/adr/0044-isolate-release-migrations-from-serving-code.md):
`@pleey/upgrade` at `application/upgrade/` and its dedicated image replace
`backend-migrate`. Phase 03 delivered the extraction and release qualification.
All later phases put release-specific persistent-state conversions in this
package, with current application code free of historical readers/consumers.

The original design selections were reviewed individually and owner validated. On 2026-12-02, the owner reopened backend source/package structure in [ADR 0042](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md). All B01-B18 decisions are now owner validated, including the package/runtime ownership and [B16 Nest injection-decorator allowance](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md#b16-nest-dependency-injection-boundary-validated-2026-12-02). B16 supersedes P02-A's fully framework-free core and mandatory factory-provider target. Both backend domain and application classes may retain Nest injection metadata. No structural decision remains pending.

The owner subsequently validated B08 configurable common startup, B09 bootstrap/image packaging and B10's `docker/{images,compose}` layout on 2026-12-02, replacing the dedicated combined executable and superseding flat image-recipe locations. Use `@pleey/backend-bootstrap`, reusable role modules and private backend image recipes under `docker/images/<image>/`, including the `backend-bundle` artifact introduced in Phase 02. Include the frontend image recipe at `docker/images/frontend-web/`, keeping browser source in `application/frontend/`. Compose definitions and their mounted service configuration belong under `docker/compose/`. Helm remains under `charts/`. B07 selects `modules/`, `platform/` and `runtimes/` beneath `application/backend/src/`, with independent packages at their leaves. B15 assigns adapters and SDKs to their runtime packages. Preserve native lifecycle safety and the selected separate-image requirement. [ADR 0043](../../architecture/adr/0043-require-postgresql-for-production-persistence.md) requires PostgreSQL for production and defers persistent PGlite.

| Phase | Owner approval                                                                                      | Merged on main                                                                                                                  | Verification                                                                                                                                                 |
| ----- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01    | P01 choices and ADR 0042 B01-B18 validated by 2026-12-02                                            | [`9a6576732`](https://github.com/cloud-native-aixmarseille/pleey/commit/9a65767327920b18d1c530fb2de946ba67c2312c) on 2026-12-03 | [PR #616](https://github.com/cloud-native-aixmarseille/pleey/pull/616) and [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/46987417514) |
| 02    | P02-A revised by ADR 0042 B16, validated 2026-12-02. Other P02 choices and B07-B15 retained         | [`84138833e`](https://github.com/cloud-native-aixmarseille/pleey/commit/84138833e74b86aa3af65cc191a26736869650ef) on 2026-12-05 | [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) and [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/47493624203) |
| 03    | P03-N/S/Q/R validated 2026-12-01. ADR 0042 B05/B15 validated 2026-12-02. P03-M validated 2026-12-05 | [`ed62490c0`](https://github.com/cloud-native-aixmarseille/pleey/commit/ed62490c07e0cf823cbce69999dda9ad513088fa) on 2026-12-07 | [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633) and [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/47836282717) |
| 04    | P04-W/A/N/Q/P validated 2026-12-01. ADR 0042 B15/B16 validated 2026-12-02                           | [`685efe46c`](https://github.com/cloud-native-aixmarseille/pleey/commit/685efe46c00430f04e529994f0594885e1e680ca) on 2026-12-14 | [PR #641](https://github.com/cloud-native-aixmarseille/pleey/pull/641) and [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/49260768107) |
| 05    | P05-M/P/O validated 2026-12-01                                                                      | [`4a43017b4`](https://github.com/cloud-native-aixmarseille/pleey/commit/4a43017b498b53aceaffc9a61b277045d70315b2) on 2026-12-14 | [PR #645](https://github.com/cloud-native-aixmarseille/pleey/pull/645) and [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/49304826600) |
| 06    | P06-I/U/V validated 2026-12-01                                                                      | [`5efa488a5`](https://github.com/cloud-native-aixmarseille/pleey/commit/5efa488a5eaf01cc62bd138c3cce34e00f13cc12) on 2026-12-15 | [PR #646](https://github.com/cloud-native-aixmarseille/pleey/pull/646) and [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/49504884924) |

### Release qualification

The [Phase 06 merge measurements](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#phase-06-merge-qualification-2026-12-15) apply to that revision. Run the [workstation capacity checks](../../deployment/qualification.md#workstation-capacity) on the exact commit selected for release. Routine merges do not each require a new workstation run.

On 2026-12-17 the owner selected a successful build of `main` for real-world checks after implementation is complete. Deploy it to a [dedicated remote HTTPS installation](../../deployment/qualification.md#remote-test-installation) before testing. Record the deployed digests separately from the versioned release build.

As confirmed on 2026-12-15, P02-T17 and the phone portions of P06-T02 through P06-T04 remain mandatory. The owner will run the [manual phone checks](../../deployment/qualification.md#manual-phone-test-record) on iPhone Safari and Android Chrome. Both results are pending. Release remains blocked until the evidence covers both phones and the other [installed application checks](../../deployment/qualification.md#installed-application).

Keep the final agreed plan and its validation dates; use Git/ADR history for superseded discussion instead of retaining temporary proposal/evidence files. Any later owner-approved structural change must update the governing ADR and dependent plans before execution.

Exact supported package versions, measured limits and ordinary local code organization are implementation responsibilities within the validated architecture. They require verification and evidence, not a request for the owner to design every function. New libraries/frameworks, changed product policy, weakened gates or a failed selected integration require an explicit ADR review.

The [official Nest module audit](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#official-nest-module-audit) covers every backend phase. Recheck official module capabilities before introducing custom plumbing, while preserving the validated providers, Clean Architecture and SOLID boundaries, and one owner per behavior.

[ADR 0041](../../architecture/adr/0041-rebuild-helm-delivery-with-explicit-ownership.md) governs the complete Helm rebuild in Phase 01, including the component scopes, backend configuration endpoint, external Secret references, migration/schema gates and native verification pipeline. P01-H also resolves P04-P's chart ownership choice. Later phases extend the same chart foundation. Phase 06's installed identity, optional installation action and safe updates reuse the ordinary online application lifecycle.

## Implementation review and execution

### Before changing code

1. Read the applicable repository instructions, governing ADRs, current phase and predecessor's release evidence. Confirm that the phase's design selections are validated and its predecessor is merged and usable.
2. Audit the actual implementation base. The original source links refer to application baseline `61d8f465ff8e3fe9fb515e7000a33de46db0771b` before the six implementation PRs. Resolve moved paths without copying obsolete implementations or discarding new product behavior.
3. Inventory affected imports, data, API/CLI consumers, tests, configuration, deployment assets and generated docs. Map existing coverage to acceptance IDs before adding tests. A listed target path/command is a required deliverable where absent, not a claim that it already exists.
4. Verify current primary documentation, supported APIs, license obligations, advisories and the compatible versions of every introduced dependency/native binary/controller. Pin reproducible versions/digests under the approved latest-stable policy. Previous research and ADR evidence are not current production qualification.
5. Establish the data/upgrade strategy and isolated verification resources. Breaking changes are accepted; data loss, permission loss and unacknowledged feature removal are not. Preserve authored content, identifiers, accepted work and durable outcomes.

### Implement one complete release

- Enforce [business rule ownership](../../development/index.md#business-rule-ownership) and [ADR 0045](../../architecture/adr/0045-enforce-business-rule-ownership.md) in every phase. Identify the core owner of each infrastructure decision; preserve locked validation and batched persistence.
- Apply the shared [Clean Architecture and SOLID contracts](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#clean-architecture-contracts): business/use-case code with the B16 Nest injection-metadata allowance, framework-free contracts, narrow interfaces, substitutable infrastructure adapters and explicit composition. Each backend role has its own workspace package and shares business implementations. Extend the mandatory architecture linter rules whenever a package or allowed dependency edge is introduced; avoid a generic repository, transport, task or workflow framework.
- Implement each replacing behavior once, switch all consumers and remove its old owner in the same PR. Preserve useful pure rules and historical migration provenance. No empty future-role packages, unused adapters, duplicate runtime mirrors or disabled unfinished path may remain.
- Follow [ADR 0044](../../architecture/adr/0044-isolate-release-migrations-from-serving-code.md) and the [upgrade coding rule](../../development/index.md#release-upgrade-code) for each persistent-state transition. Phase 03 establishes the standalone upgrade package; subsequent phases extend it. Preserve native history and data, verify required conversion before activation, and keep upgrade code out of serving dependencies/images.
- Complete backend, frontend, generated contracts, database migration, configuration, Compose, Helm, images, CI routing and user/operator documentation for the phase's enabled paths. An installation must not need the next phase to repair its dependency graph.
- Preserve disabled capability behavior and useful minimal deployments. Settings select providers/capabilities through composition; do not introduce named application profiles or provider branches in business/frontend code.
- Run mutations, destructive migration rehearsal and failure injection only on isolated synthetic installations. Reuse existing test/build tools. Track and clean task-owned processes, containers and disposable resources without touching user data or shared infrastructure.
- Keep root readmes focused on end users. Update guide sources, i18n and generated usage artifacts together. Regenerate action/workflow/chart documentation from its existing source; never hand-edit generated output.

### Verification and evidence

Acceptance IDs identify distinct observable outcomes, not a required test file per row. Reuse sufficient existing tests; add the cheapest reliable check for a supported uncovered failure. Pure rules belong in unit tests, transaction/SDK guarantees need actual integration, and native deployment/mobile/load claims need the named real environment.

Each implementing PR must record:

| Evidence            | Required content                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Scope and ownership | Final behavior, reviewed choices, changed boundaries and removed legacy owners                                                |
| Compatibility       | Actual package/image/controller/database/browser versions and relevant advisories/licenses                                    |
| Verification        | Acceptance ID to existing/new check mapping, exact commands, environment, timings, results and final artifact digests         |
| Data and release    | Fresh install, previous-release upgrade, failed migration/retry, supported rollback or restore and data-preservation evidence |
| Operations          | Required resources/secrets, capability combinations, readiness/shutdown, bounded failure behavior and useful diagnostics      |
| Completion          | Final-commit required CI, generated docs freshness and no pending required follow-up implementation                           |

Use the execution commands introduced by Phase 01 plus each phase's focused integration, browser, deployment and failure gates. Preserve existing module-export, resolver, pagination, architecture, type, i18n and documentation checks. Render-only Helm, mocked libraries, prototypes and configured tests are not proof of actual production behavior.

Do not mark an unexecuted check passed. Missing hardware, credentials, actual-device access or platform support remains an explicit release blocker for the affected support claim; finish independent work and obtain the missing resource or an owner-reviewed scope change. Do not invent compatibility evidence to close a phase.

### Before merge and handoff

Review the final diff against the phase's implementation and deletion inventories. Verify all public paths work, enabled accepted jobs can complete and no required field/handler/migration is deferred. Run final CI on the actual reviewed commit and preserve the tested immutable release artifacts.

Update ADR adoption and scoped supersession links using repository practice. Record phase completion and its implementation PR/release in this index only after the outcome is delivered. The next agent consumes the merged foundation and adds the next capability; it must not repeat migration work already completed.

## Validated decisions

| ADR                                                                                           | Final decision                                                                                  | Introducing phases  |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------- |
| [0028](../../architecture/adr/0028-unify-authentication-with-better-auth.md)                  | Better Auth, native guests/admin tooling, safe linking/recovery and baseline request protection | 02                  |
| [0029](../../architecture/adr/0029-retain-guest-identities-independently-of-party-history.md) | Temporary guest identities independent of permanent participation history                       | 02                  |
| [0030](../../architecture/adr/0030-retain-graphql-for-management.md)                          | Retain GraphQL/Apollo; durable media/import processing and atomic publication                   | 02, 03              |
| [0031](../../architecture/adr/0031-use-colyseus-for-authoritative-gameplay.md)                | Colyseus native gameplay, private-party admission, protected views and worker routing           | 02, 04              |
| [0032](../../architecture/adr/0032-persist-game-commands-and-fence-runtime-ownership.md)      | Durable commands/receipts, fenced ownership, recovery and retained game history                 | 02, 04              |
| [0033](../../architecture/adr/0033-coordinate-browser-recovery-with-xstate.md)                | XState product lifecycle, Web Locks guest bootstrap and shared native React room integration    | 02, 04              |
| [0034](../../architecture/adr/0034-release-complete-self-hosted-production-versions.md)       | Complete Compose/Helm releases, separate role images and controlled migrations/recovery         | All                 |
| [0035](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md)      | Safe handover, Temporal coordination, fleet lifecycle and optional Kubernetes autoscaling       | 02 baseline, 04, 05 |
| [0036](../../architecture/adr/0036-add-an-installable-pwa-with-conservative-updates.md)       | Lightweight online gameplay and optional manifest-based installation without a service worker   | 02 baseline, 04, 06 |
| [0037](../../architecture/adr/0037-separate-product-capabilities-from-deployment-profiles.md) | Startup capabilities without profiles, OpenFeature and uniform OpenDAL storage                  | 02-04               |
| [0038](../../architecture/adr/0038-assess-embedded-and-server-database-backends.md)           | PostgreSQL with Drizzle and native pg-boss; persistent PGlite deferred by ADR 0043              | 02 onward           |
| [0039](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md) | One backend codebase, independent role entrypoints and shared business rules                    | 01 onward           |

All rows above and their detailed phase selections are owner-validated architecture. Numerical tuning, exact dependency versions and runtime qualification remain implementation work.

## Existing decision boundaries

| Existing decisions                                                                                                                                               | Treatment during implementation                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [0001 stack](../../architecture/adr/0001-adopt-the-current-application-stack.md), [0008 NestJS](../../architecture/adr/0008-upgrade-the-backend-to-nestjs-12.md) | Update the active stack as each replacement lands; retain TypeScript, React, Nest and the monorepo                                          |
| [0002 Clean Architecture](../../architecture/adr/0002-use-clean-architecture-with-strict-boundaries.md)                                                          | Preserve dependency direction and resolver/use-case boundaries through all adapter changes                                                  |
| [0004 GraphQL/Socket.IO](../../architecture/adr/0004-use-graphql-for-primary-api-and-socketio-for-realtime.md)                                                   | Retain GraphQL management; replace Socket.IO and overlapping realtime behavior in Phase 02                                                  |
| [0009 identity](../../architecture/adr/0009-harden-identity-recovery-and-sessions.md)                                                                            | Replace custom credentials/sessions in Phase 02 while retaining workspace, recovery, accessibility and translated account behavior          |
| Existing media/upload decisions                                                                                                                                  | Preserve audiences, supported formats and permissions; adopt durable processing and ADR 0037's common storage/delivery boundary in Phase 03 |
| Existing settings, themes, resource permissions, scoring, reading/answering and True/False order                                                                 | Preserve product semantics, with the explicit snapshot, privacy and deletion rules in ADRs 0031/0032                                        |
| Existing pagination, shared library, CI, forms, design system and documentation decisions                                                                        | Preserve useful contracts; update only the integration affected by each replacement                                                         |

Use the [ADR registry](../../architecture/adr/index.md) for the complete existing records. Do not declare a whole earlier ADR superseded when only one of its decisions changes, or recreate missing historical records as part of modernization.

## Scope limits

New leaderboard downloads and detailed party reports are deferred to a dedicated ADR under [issue #586](https://github.com/cloud-native-aixmarseille/pleey/issues/586). Existing results/history and their integrity remain required now.

[PR #610](https://github.com/cloud-native-aixmarseille/pleey/pull/610) remains open at the owner's request, and [issue #596](https://github.com/cloud-native-aixmarseille/pleey/issues/596) tracks the original request. [ADR 0037](../../architecture/adr/0037-separate-product-capabilities-from-deployment-profiles.md) governs the implemented capabilities.
