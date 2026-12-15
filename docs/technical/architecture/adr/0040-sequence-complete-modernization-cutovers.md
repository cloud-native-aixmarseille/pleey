# ADR 0040: Sequence complete modernization cutovers

- Status: Accepted
- Proposed date: 2026-11-30
- Accepted date: 2026-12-03
- Owner validation: Revised six-phase boundaries validated on 2026-11-30; all detailed phase selections validated by 2026-12-01.
- Implementation: [PR #616](https://github.com/cloud-native-aixmarseille/pleey/pull/616) started the approved sequence. [All six implementation PRs](../../plans/0027-0036-architecture-modernization/index.md#phase-validation) merged by 2026-12-15. Release qualification remains separate.

## Context

The owner requires one complete, mergeable production PR per phase and wants to avoid implementing adapters that a later phase immediately replaces. The earlier order migrated custom identity and gameplay persistence to Drizzle before replacing those implementations with Better Auth and Colyseus.

The repository illustrates the coupling: `PrismaUserAuthenticationRepository` owns custom session transactions, while `PrismaPlayerPartyActionRuntimeAdapter` combines legacy participant identity, live state and score persistence. Porting these implementations unchanged would create disposable work. Complete cutovers must preserve useful business rules, authored data and history.

## Decision

The owner subsequently validated
[ADR 0044](./0044-isolate-release-migrations-from-serving-code.md) on
2026-12-05. Phase 03 must deliver the `@pleey/upgrade` extraction and remove
historical conversion from serving packages in that same PR. This explicitly
revises the earlier migration package/image ownership; it does not establish a
second migration owner or rewrite published SQL history. Later phases add their
required persistent-state transitions to this package, preserving the existing
fresh-install, retry, restore and release-activation contracts.

Each phase has one implementation PR. [ADR 0043](./0043-require-postgresql-for-production-persistence.md) limits production persistence to PostgreSQL and defers persistent PGlite.

| Phase | Complete release outcome                                                                                                                                         |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01    | Reproducible workspace and production delivery for the current working product                                                                                   |
| 02    | Coordinated Drizzle/PostgreSQL, Better Auth, ordinary jobs and durable single-worker Colyseus cutover, including the selected HTTP adapter and browser lifecycle |
| 03    | Durable media/import processing and uniform multi-backend storage                                                                                                |
| 04    | Distributed parties, automatic safe handover, fleet routing and complete distributed deployment                                                                  |
| 05    | Ordinary-worker autoscaling and sustained operational qualification                                                                                              |
| 06    | Optional installation of the same online application                                                                                                             |

The owner accepts a larger Phase 02 PR to avoid intermediate identity/game rewrites. Internal development commits and focused review checkpoints are allowed, but do not merge partial foundations that cannot run the complete product. The core release supports one realtime owner; Phase 04 adds the distributed capability rather than a second game implementation.

A later phase may add schema migrations, fields, adapters for a newly delivered capability, deployment resources and verification. It may edit shared files to integrate those additions. It must not replace a new foundation from an earlier phase merely because that foundation was knowingly temporary, introduce parallel owners, or leave cleanup as another phase's responsibility.

Retain existing production behavior until its replacing phase. Existing synchronous media processing can remain through Phase 02; do not build a new temporary processing system there. Move persistence-only responsibilities into reusable Drizzle adapters once, keeping the existing storage/processing implementation until Phase 03 replaces it. Existing Prisma migration execution remains in the Phase 01 delivery until the complete Phase 02 cutover replaces it; no temporary migration abstraction or second migration owner is needed.

Phase 01 establishes HTTP integration and migration execution around the existing product, plus reusable backend packaging and mandatory package-boundary linting. [ADR 0042](./0042-review-backend-feature-and-runtime-boundaries.md) subsequently validates business/technical package ownership, common serving startup and concrete image/bootstrap ownership; B07 selects the physical package groups, B14/B15 assign module/runtime integrations, and B16 permits Nest injection metadata in backend domain/application. All B01-B16 choices were owner validated on 2026-12-02; the structural revision remains to implement. Implement `@pleey/backend-bootstrap` and the real Phase 01 image recipes under `docker/images/`, with Compose definitions/service configuration under `docker/compose/` as validated in B10; later phases add complete role integrations and their recipes as needed. Do not create a temporary all-roles application package, empty role manifests or factory-only copies of legacy identity/game code; move reusable source once into the selected owners and replace superseded behavior in its coordinated cutover. Grouping directories are not application packages. Qualify Biome/dependency-cruiser against the actual workspace and approved startup/image dependencies in Phase 01.

The owner's 2026-12-01 request adds a complete Helm chart rebuild to Phase 01 delivery, specified in [ADR 0041](./0041-rebuild-helm-delivery-with-explicit-ownership.md). Its detailed chart choices were validated on the same date. This does not add another phase: the replacement supports the current product and supplies a lasting values/resource-ownership model for later roles and capabilities. Preserve data and shared cluster resources, remove the old chart implementation and update all packaging/test consumers in the same PR.

Phase 02 includes authored-value normalization, deletion/relocation integrity, immutable played content and baseline weak-network/mobile behavior because its new game runtime depends on them. It also supplies startup capability evaluation and a usable minimal installation, including absent optional services. Media/import capabilities may retain their current synchronous processing when enabled until Phase 03; accepted existing data and work remain supported.

Phase 04 supplies the entire enabled-distributed contract, including Temporal, Valkey, native room placement, worker routing, planned handover, crash reconstruction, versioned coordination and the approved optional realtime/coordination HPA integrations. It retains the two-worker development default and both distributed load profiles. Phase 05 cannot postpone correctness or safe removal; it extends working operation and adds ordinary PostgreSQL consumer autoscaling.

## Review and execution contract

The [implementation plan index](../../plans/0027-0036-architecture-modernization/index.md#implementation-review-and-execution) defines how each phase is validated and completed. Inherited ADR choices remain approved. Each phase records separately validated naming, integration and operating choices with stable review IDs. The owner completed all six detailed phase reviews on 2026-12-01; approval of the sequence alone did not authorize those choices.

Before implementation, confirm the recorded selections still apply to the actual base. During implementation, qualify exact compatible versions and measured settings without silently changing selected tools or weakening contracts. A material incompatibility or new architectural selection reopens the relevant ADR for owner review; ordinary measured tuning does not require the owner to design low-level code.

Each PR contains the complete backend/frontend/data/deployment/documentation change, removal inventory and evidence for its acceptance criteria. No dead scaffolding, disabled unfinished product path, parallel legacy protocol or required follow-up implementation PR is a valid merge state. Real-environment checks that cannot be executed remain explicit release blockers.

This decision supersedes delivery sequencing in ADRs 0028-0039 and the earlier phase map. It preserves their approved architecture, product policies and final support requirements. Update their phase references and use the [phase map](../../plans/0027-0036-architecture-modernization/phase-map.md) as the current delivery order.

## Consequences

Phase 02 has a larger review and migration surface, so it needs ordered internal milestones and complete regression evidence before merging. The benefit is one persistence/identity/game cutover with no new legacy adapters to remove later. Phase 01 remains independently useful, and subsequent releases add capabilities to the same core.

Production readiness is an acceptance result, not a property conferred by a detailed plan. Device behavior, provider compatibility, data migration and load targets still require executed evidence from the implementing artifact.

## Phase 02 implementation evidence (2026-12-03)

[PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) implements
the coordinated cutover from merged Phase 01. The mapping below identifies
automated coverage actually exercised locally and in CI. Final reviewed-commit CI and
P02-T17 remain separate gates; this record does not mark the release complete.

The [runtime qualification run](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/47199644628)
passed workspace tests and CodeQL, native image checks and vulnerability scans
on AMD64 and ARM64, and the complete 13-minute Helm lifecycle rehearsal.

| Acceptance IDs | Executed evidence                                                                                                                                                                                                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P02-T01, T20   | Native database/migration integration and packaged Kind fresh install, schema rejection/retry, previous-chart import, explicit restore invalidation and retained reinstall; details in [ADR 0043](./0043-require-postgresql-for-production-persistence.md#migration-and-restore-qualification-2026-12-03). |
| P02-T02, T08   | `job-transaction.int.spec.ts`, persistence adapters and native worker/mail integration cover transaction acceptance/rollback, retained jobs, retries, failure settlement and shutdown against PostgreSQL.                                                                                                  |
| P02-T03, T04   | Native identity, account-administration and reset-delivery integration; actual HTTP sign-in/session protection; packaged admin command; account/session browser journeys.                                                                                                                                  |
| P02-T05        | `guarded-authentication-database.int.spec.ts`, answer/admission/identity-mutation concurrency checks and native publication checks exercise current authorization at the protected boundary.                                                                                                               |
| P02-T06        | Native linking guard and transfer-store integration plus account-provider/identity-linking UI tests cover conflicts, explicit consent, cancellation, deadlines and partial effects.                                                                                                                        |
| P02-T07        | Native guest-retirement/transfer checks and two packaged 100-guest cohorts; measured backlog evidence in [ADR 0029](./0029-retain-guest-identities-independently-of-party-history.md#packaged-cleanup-qualification-2026-12-03).                                                                           |
| P02-T09        | Native authentication-client and account-provider tests cover coalesced checks, Web Locks, unavailable sessions, superseded refresh and obsolete identity work.                                                                                                                                            |
| P02-T10        | Retained quiz/prediction rules, native room/admission/lifecycle integration and the 22 product browser journeys in Kind.                                                                                                                                                                                   |
| P02-T11        | Native answer/host persistence, receipt retention and queued-command-lane checks cover replay, payload conflict, deadlines, failed commits, saturation, batching barriers and actual settlement.                                                                                                           |
| P02-T12        | PostgreSQL lock-store/publication checks and an actual packaged-process `SIGKILL`; details in [ADR 0032](./0032-persist-game-commands-and-fence-runtime-ownership.md#packaged-crash-recovery-qualification-2026-12-03).                                                                                    |
| P02-T13        | Native room and publication wire checks cover initial state, patches, reconnect authorization, audience views and revocation.                                                                                                                                                                              |
| P02-T14        | Played-content, management and workspace persistence integration cover immutable first-start content, source edits, game deletion and relocation.                                                                                                                                                          |
| P02-T15        | Explicit NodeAdapter HTTP/native-auth integration, generated GraphQL operation checks and production browser upload/media delivery.                                                                                                                                                                        |
| P02-T16        | Three 200-player bursts with a separate native SDK generator and cleanup contention; resources and measurements in [ADR 0032](./0032-persist-game-commands-and-fence-runtime-ownership.md#phase-02-answer-burst-qualification-2026-12-03).                                                                 |
| P02-T17        | Not executed on physical devices. Owner review requested before release; browser emulation is not a substitute.                                                                                                                                                                                            |
| P02-T18, T22   | Built-browser throttled loading, withheld confirmations, native reconnect and failed lazy asset loading; component update guidance checks. Measurements and limits are in [ADR 0033](./0033-coordinate-browser-recovery-with-xstate.md#built-browser-qualification-2026-12-03).                            |
| P02-T19        | Native provider/bootstrap checks and packaged minimal bundle with optional services disabled; invalid Helm/capability configurations rejected.                                                                                                                                                             |
| P02-T21        | Workspace guards, architecture/exports audit, builds and AMD64 native image checks; image scans and ARM64 qualification remain required in final CI.                                                                                                                                                       |

The full workspace test run passed 1,987 tests. Twelve native media cases passed
separately in the existing CI image in 9.83 seconds; the opt-in load case passed
in 13.58 seconds. User-guide capture covered seven guides in both languages in
43.3 seconds after the final dependency update, followed by generated-output checks. Documentation local links
passed validation. The maintained Kubernetes lifecycle harness extends the
existing cluster rather than provisioning a second test platform: its crash and
cleanup cases cover process and scheduling boundaries that unit tests cannot
establish.
