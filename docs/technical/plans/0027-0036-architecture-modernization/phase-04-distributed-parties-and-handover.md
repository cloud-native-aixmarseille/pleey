# Phase 04: Distributed parties and safe handover

- P04-W/A/N/Q/P received owner approval on 2026-12-01. Implementation merged in [PR #641](https://github.com/cloud-native-aixmarseille/pleey/pull/641) on 2026-12-14. Each release revision still requires capacity qualification.
- Structural refinement: [ADR 0042 B15](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md#b15-runtime-specific-adapter-ownership-validated-2026-12-02), validated on 2026-12-02, assigns native SDK adapters to their consuming realtime, worker, coordination and fleet-control runtimes.
- Approved scope: [ADR 0040](../../architecture/adr/0040-sequence-complete-modernization-cutovers.md).
- Prerequisite: [Phase 03](phase-03-media-imports-and-storage.md) merged and deployable.
- Implementation PR: [#641, `feat(realtime): support distributed parties and safe handover`](https://github.com/cloud-native-aixmarseille/pleey/pull/641).
- Next release: [Phase 05](phase-05-autoscaling-and-operations.md).

Read the [shared execution contract](index.md#implementation-review-and-execution). This release makes the optional distributed capability usable in production on Compose and Kubernetes. Keep the existing single-worker installation complete and free of distributed dependencies. PostgreSQL remains the production database under ADR 0043; persistent embedded installations remain deferred. Do not postpone fleet correctness, basic operations or the approved distributed load gates to Phase 05.

## Owner validation

The [official Nest module audit](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#official-nest-module-audit) led to P04-W, validated on 2026-12-01: retain Temporal for distributed-party coordination and its native worker-version lifecycle. Do not introduce `@nestjs/workflows` or replace the Phase 02/03 ordinary-job foundation. Temporal remains absent when distributed parties are disabled.

| ID    | Selection to validate                            | Required comparison                                                                                                     | Status               |
| ----- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | -------------------- |
| P04-W | Coordination engine after official-module review | Retain Temporal and its native worker-version rollout/retirement; no second coordination engine or ordinary-job rewrite | Validated 2026-12-01 |

The [P04-W comparison](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#native-workflow-comparison-for-p04-w) records the verified native dispatch capability, infrastructure trade-off and limits of the isolated probe. The owner validated retaining Temporal; full production qualification remains required.

Inherited choices come from [ADR 0031](../../architecture/adr/0031-use-colyseus-for-authoritative-gameplay.md), [ADR 0032](../../architecture/adr/0032-persist-game-commands-and-fence-runtime-ownership.md), [ADR 0033](../../architecture/adr/0033-coordinate-browser-recovery-with-xstate.md) and [ADR 0035](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md): native Colyseus/Valkey, PostgreSQL ownership/fencing, Temporal bounded workflows, one fleet controller, native platform controllers, stable sessions with reconnection and distinct planned/crash continuation policies. No separate browser gateway or replacement game framework is proposed.

| ID    | Selection to validate          | Recommendation and consequence                                                                                                                                                                                                                        | Status               |
| ----- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| P04-A | Lifecycle application boundary | Inspection, begin/cancel drain and reconciliation use cases with plain contracts and B16-permitted Nest injection metadata; narrow application interfaces, infrastructure adapters and Nest composition; immutable identities and enforced boundaries | Validated 2026-12-01 |
| P04-N | Durable names                  | `WorkerInstance` / `worker_instances`, `PartyTransfer` / `party_transfers` and `WorkerDrain` / `worker_drains`: process incarnation, party movement and exact-worker drain evidence; Colyseus retains placement/discovery                             | Validated 2026-12-01 |
| P04-Q | Execution separation           | `coordination` and `fleet-control` entrypoints; a distinct short pg-boss delivery pool, Temporal coordination task queue and realtime preparation activity queue                                                                                      | Validated 2026-12-01 |
| P04-P | Platform packaging             | Separate shared Kubernetes prerequisites from the Pleey Helm release; provide tested upstream setup commands/configuration and reuse existing controllers; Compose uses the same application lifecycle contract through its own adapter               | Validated 2026-12-01 |

The selected libraries/controllers remain approved, but their exact compatible versions, limits, lease settings, reattachment window and shutdown budgets require actual qualification. If a native hook or supported controller cannot meet the contract, stop that affected claim and bring evidence back for an ADR decision; do not silently substitute forced termination or a custom controller framework.

The 2026-12-01 chart rebuild request moves the shared-prerequisite ownership review into [P01-H / ADR 0041](../../architecture/adr/0041-rebuild-helm-delivery-with-explicit-ownership.md). The owner validated P01-H on 2026-12-01, explicitly resolving P04-P. Phase 04 then extends the completed replacement chart with the selected distributed resources, without introducing another chart architecture.

## Starting points and ownership

Extend Phase 02's room/command/receipt/participant/ownership/browser implementations and Phase 03's processing resource budgets. Use the existing backend composition roots and deployment definitions from earlier phases. Introduce the complete `@pleey/backend-coordination` and `@pleey/backend-fleet-control` packages at sibling `application/backend/src/runtimes/coordination/` and `application/backend/src/runtimes/fleet-control/` locations under ADR 0042 B18, with separate images. Extend the existing package/layer lint matrix; do not create another copy of business rules or import a sibling role's private source.

| Owner                           | Responsibility in this release                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Domain/application              | Gameplay rules, authorized mutations, lifecycle intent, durable effect preconditions and reconciliation    |
| Colyseus                        | Rooms, native placement/discovery, sockets, Schema/StateView and native reattachment mechanics             |
| PostgreSQL/Drizzle              | Canonical party owner/generation, committed outcomes, operation/effect evidence and atomic intent delivery |
| Temporal                        | Bounded handover/recovery progression, waits, retries and required workflow code-version routing           |
| Fleet controller                | Actual platform inventory, owned routes and connection of removal intent to the lifecycle boundary         |
| Native workload controllers/HPA | Workload/version rollout and desired replica counts under their separate approved responsibilities         |
| Browser XState actors           | Product recovery presentation and uncertainty around the existing native room owner                        |

Keep SDK/workflow/platform DTOs in infrastructure/composition. Temporal workflow code must obey SDK determinism and call activities for external effects; it must not import Nest startup, database clients, wall-clock application services or room instances into workflow execution.

Implement the validated [lifecycle application contract](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#lifecycle-application-contract) and [Clean Architecture contracts](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#clean-architecture-contracts). Shared application code owns the use cases and consumer-specific interfaces. Role adapters own native mappings and effects; each role's composition root binds them. Extend dependency-cruiser/Biome coverage to these packages and reject framework imports into the core, cycles and private cross-role imports. Reuse existing ports where their contract fits; introduce no generic lifecycle framework or duplicate business behavior.

## Ordered implementation

### 1. Add distributed composition and durable operations

Enable distributed parties only with PostgreSQL and valid required services. Use native RedisPresence/RedisDriver with Valkey; qualify the actual selected versions and failure behavior. Keep the single-worker local presence/driver branch solely in composition, without forking domain rules or browser contracts.

Add reviewed schema changes for the validated [lifecycle records](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#lifecycle-records), covering operation identity, source/destination incarnation, expected generation, phase evidence, cancellation intent and terminal outcome. Reuse the canonical ownership row and fencing operations. Define conditional transitions and idempotent effect receipts; a timeout or transport reply is not proof that an external effect did not happen.

Implement the inspection, begin-drain, cancel-drain and reconciliation use cases before wiring their callers. Use explicit commands/results and constructor-injected interfaces; map platform-specific identities at the adapter boundary. Preserve the distinction between accepted intent and verified completion, and reject stale incarnation/generation inputs. Keep cancellation and duplicate-call decisions in these shared operations so Compose, Kubernetes and Temporal activities cannot apply conflicting rules.

Atomically record an operation plus native pg-boss start delivery, reusing Phase 02's `@pleey/backend-jobs` infrastructure from [ADR 0042 B13](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md#b13-ordinary-job-infrastructure-ownership-validated-2026-12-02). Keep Temporal-specific mapping in its consuming runtime adapter and lifecycle rules in the parties application boundary. The relay uses operation-derived Temporal workflow identity and explicit running-conflict/completed-reuse policies. Reconcile already accepted starts before acknowledging delivery. Durable application evidence survives workflow-history/job retention. Failed delivery is observable and recoverable without a browser or another request.

Apply B15's concrete owners: the ordinary-worker runtime owns the Temporal start-delivery client adapter, realtime owns room-bound preparation activity adapters, coordination owns native workflows/worker registration, and fleet control owns platform/routing clients and credentials. SDKs may be dependencies of several actual consumers; keep the generic pg-boss package independent of Temporal/Colyseus and do not import private peer-runtime code to share behavior. Reuse the parties application contracts and validate each role's packaged dependencies and lifecycle.

Wire the validated [execution separation](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#temporal-coordination) through native queue consumers and the existing role composition contracts. Reuse the ordinary-worker image for its dedicated short-delivery pool. Declare bounded polling/concurrency, resource and connection budgets for each pool/role; account for rollout overlap. Keep platform credentials exclusive to fleet control and start these consumers only when distributed parties are enabled.

Deploy self-hosted Temporal with its native schema tasks and separate restricted application, persistence and visibility databases. Allow the approved shared PostgreSQL server default and a dedicated server setting. Bound combined pools and load; application migration credentials cannot administer Temporal databases. Distributed-off installations start neither Temporal clients nor these resources.

### 2. Implement preparation and authority transfer

Create bounded workflows around the existing application effects. Eligible realtime instances consume preparation activities only while their native matchmaker, version and route are ready. Stop accepting preparation when draining. Use native Colyseus placement and remote room calls; test fallback paths so a retiring source cannot prepare its own replacement.

Prepare inactive destinations and immutable played content while the source continues. No prepared destination may advance time, accept mutations, publish private state or count itself as authoritative. Bound overlap and clean abandoned preparation using verified operation evidence.

At cutover, close new placement/admission, quiesce through the existing per-party mutation lane and settle real transactions. Freeze remaining answer time; persist final answers, phase, memberships and controller generations. Refresh mutable successor state from that boundary before conditional authority transfer. SQL locks cover only short database operations.

Activate only after verifying current ownership and reachable routing. Stop stale source writes and publication through the same Phase 02 fences. Dispose source execution and prove every pending seat, mutation, lease and projection is settled before authorizing removal. Natural party completion needs no successor. A canceled operation after committed transfer cannot restore old authority.

Implement the approved destination-side reattachment barrier for previously running parties, with a qualified finite window and early completion for eligible controlling participants. Exclude observer tabs, host screens, prior disconnections and lost eligibility. Preserve paused parties and remaining time. Do not wait for browser reattachment before releasing a safely drained source.

### 3. Complete crash recovery and browser behavior

Reconcile expired ownership and unfinished operations automatically at startup and through bounded native Temporal scheduling. Reuse the Phase 02 reconstruction operation; distributed composition must not also run an independent local recovery scheduler. Check current durable evidence before deciding whether a handover succeeded or a crash policy applies.

For abrupt loss or incomplete transfer, reconstruct and pause for the host, retaining acknowledged answers and excluding the unclosed interrupted round exactly once. A retired source's later loss must not interrupt its successor. A successor's own failure is a distinct recovery. Engine retries cannot authorize stale writes or override current ownership.

Extend the existing room/identity actors to resolve current authority and reattach without relying on a final source notification. Reconcile uncertain commands using the same semantic identity/receipt rules. Recheck current cookies, membership, private-party admission and controller generations. Do not issue a second guest identity or retain a second room owner during movement.

### 4. Deliver routing and the fleet controller

Use the approved official Kubernetes client for list/watch, owned Services/HTTPRoutes and exact-container exec. Use official Docker/Compose CLI commands with structured arguments and machine-readable inspection on Compose. Only fleet control receives platform credentials. Workers expose a bounded loopback lifecycle interface accessed by the bundled Node command; minimal images require no shell.

Validate installation identity, Pod UID/full container ID, process incarnation, operation identity and generation for each mutation. Treat missing/partial inventory as uncertainty, not deletion permission. Reconcile on startup after interrupted commands. Run one active controller without overlapping route publishers during replacement; expose that availability limit honestly.

Kubernetes uses Gateway API/Traefik per-worker Service/HTTPRoute resources. Compose uses atomic Traefik File provider updates through a shared parent directory mounted read-only by the proxy. Register reachable routes before activation, keep source routes through preparation and remove only verified obsolete owned routes. Do not use `@colyseus/traefik` or platform credentials in room workers.

### 5. Integrate safe workload changes

On Kubernetes, supply the approved OpenKruise CloneSet before-deletion integration, Temporal Worker Controller and optional HPA/Prometheus Adapter configuration for realtime and coordination workers. Qualify hook arming/release/cancellation, rollout, renewed demand and deletion races on the actual latest supported Kubernetes minor. Direct deletion/eviction still needs bounded shutdown and crash recovery.

On Compose, run two realtime workers in development with distributed dependencies. Production supports configured counts and automatic safe drain on the qualified native `pre_stop` paths. Verify that a failed hook preserves a healthy source. Prepare replacement capacity before commands whose successor creation follows the stop hook; serialize conflicting desired-count changes and retry deferred reductions. Forced Engine stops remain failure cases, not the normal scale-down path.

Check final-fleet capacity before optional reduction. Temporary surge does not prove a smaller fleet can hold all parties. Defer unsafe removal with a visible reason; allow configurable spare capacity without requiring permanent N+1. Adding workers enables new placements; only sustained measured pressure justifies bounded selective moves. Do not continuously rebalance healthy rooms.

Keep one owner for each desired count. HPA owns it when enabled, configured values otherwise; Helm/GitOps does not overwrite active scaling. Use fresh role/version-scoped metrics and bounded stabilization. Fixed-count installations require no autoscaling metrics stack. Reuse cluster-owned CRDs/controllers/certificates without deleting shared resources on uninstall.

Add P04-Q's dedicated pg-boss start-delivery pool through the [P05-P pool boundary](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#ordinary-worker-pool-configuration-review), owner validated on 2026-12-01. Extend Phase 03's `backend.roles.worker.pools` bindings with a separate fixed-count pool and reserved execution/connection budgets, reusing the ordinary-worker image. Ordinary-pool HPA arrives in Phase 05; do not duplicate that autoscaler here or mix the relay with media/import consumers.

### 6. Qualify version rollout, operations and removal

Use native Temporal Worker Versioning with Pinned bounded workflows and immutable old images while required operations still need them. Keep one evolving source implementation. Prove retirement eligibility and activity compatibility separately; workflow pinning does not automatically version all realtime activity consumers. Optional upgrades defer if safe overlap cannot be supplied.

Complete release manifests, native engine migration order, rollback restrictions, pool/resource budgets, routes, readiness, bounded shutdown and backup/restore procedures now. Restore must reconcile application/engine/object evidence and invalidate old authority as specified by the ADRs. Distributed recovery cannot require an operator to manually choose each destination.

Remove obsolete single-worker deployment assumptions only where distribution replaces them. Keep the supported single-worker composition and recovery operation. Remove temporary migration hooks, alternate room registries, duplicate ownership rows or polling orchestrators introduced during development. Update generated operator/user guides with real tested commands and platform limitations.

## Acceptance and failure coverage

| ID      | Required proof                                                                                                                                                                                       | Layer                                                               |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| P04-T01 | Distributed on/off configuration, native Valkey discovery, two-worker Compose and independent role images work; embedded remains exclusive and service-minimal                                       | Actual deployment                                                   |
| P04-T02 | Duplicate/lost Temporal start delivery, engine outage and retained-history expiry preserve one operation and observable accepted work                                                                | PostgreSQL/pg-boss/Temporal integration                             |
| P04-T03 | Preparation failure, native fallback, stale capacity and drain races never create an active unauthorized successor                                                                                   | Native SDK/process integration                                      |
| P04-T04 | Planned transfer preserves acknowledged answers, scores, remaining time and controller identity; source is provably drained                                                                          | Multi-process failure injection                                     |
| P04-T05 | Source/destination loss at every transfer boundary, delayed effects and stale generations preserve one authority and the correct continuation policy                                                 | Database/process failure injection                                  |
| P04-T06 | Recovery is triggered without a browser; completed versus unclosed rounds are handled exactly once                                                                                                   | Reconciliation integration                                          |
| P04-T07 | Reattachment window, missing final notification, unknown answer outcome, private membership and explicit takeover follow the existing contract                                                       | Native clients plus browser/mobile                                  |
| P04-T08 | Route readiness/removal, watch loss, controller restart and partial inventory protect existing traffic and shared resources                                                                          | Actual Traefik/Compose/Kubernetes                                   |
| P04-T09 | Compose growth/reduction/replacement, failed/canceled hooks and interrupted CLI execution retry safely using actual container identity                                                               | Qualified Compose CLI                                               |
| P04-T10 | CloneSet hooks, direct deletion, rollout cancellation, concurrent removals and final-fleet capacity enforce planned versus crash behavior                                                            | Actual Kubernetes/controllers                                       |
| P04-T11 | Realtime/coordination autoscaling uses fresh scoped metrics, one count owner and safe missing-data behavior; fixed counts need no metrics stack                                                      | HPA/Prometheus Adapter                                              |
| P04-T12 | Pinned workflow rollout/rollback retains required executable versions and compatible activity consumers without duplicate effects                                                                    | Actual Temporal/controller release                                  |
| P04-T13 | 50 parties of 50 players and 49 of 50 plus one of 200 meet the approved synchronized-burst/response gates with background work                                                                       | Declared hardware/network load                                      |
| P04-T14 | Network recovery, planned pause/reattachment and crash recovery meet their separately defined timing gates                                                                                           | Timestamped fault/load runs                                         |
| P04-T15 | Shared versus dedicated Temporal PostgreSQL settings respect connection/contention budgets; backup/restore reconciles all stores and invalidates obsolete authority                                  | Database/load/restore                                               |
| P04-T16 | Least required permissions, loopback control, stale target rejection, bounded shutdown and public artifact compatibility are verified                                                                | Deployment/security boundary checks                                 |
| P04-T17 | Lifecycle use cases preserve plain contracts and adapter boundaries with B16-permitted DI metadata; no duplicate workflow/room/ownership framework; single-worker/minimal regressions remain covered | Architecture lint, focused use-case tests and deployment regression |

For P04-T13, report 2,500 and 2,650 connected players, one-second synchronized answer bursts, visible sending feedback within 100 ms and durable confirmations at p95 <= 250 ms/p99 <= 500 ms under declared suitable network conditions. Count failures/timeouts; report the 200-player party separately. Include host/observer overhead, ordinary work and database contention.

For P04-T02/T13/T14, include saturated import/media consumer pools and verify that the short start-delivery pool retains its configured capacity. Measure coordination and preparation delay alongside gameplay responsiveness; separate consumers alone do not prove acceptable performance on shared resources.

For P04-T14, preserve ADR 0035's measurement definitions: network reattachment p95 <= 3 seconds after execution/network are usable, planned gameplay pause and individual eligible-controller reattachment p95 <= 3 seconds, and crash recovery to paused playable state p95 <= 15 seconds from fault injection. Declare reachable capacity and healthy dependencies; do not hide detection time or claim immediate capacity provisioning. Preserve Phase 02's actual-device and poor-network checks.

On 2026-12-12 the owner approved running the full P04-T13/T14 capacity profiles on
the declared workstation as mandatory release checks, with evidence tied to the
tested candidate. Automatic CI retains correctness and the 200-player mixed-load
case. This changes the execution location, not the thresholds or release gate.
Follow the [qualification procedure](../../deployment/qualification.md).

Run the root checks, existing gameplay suites, distributed failure/load tests and real Compose/Kubernetes release exercises. Qualify supported library/controller/image versions together. A render-only chart, mock Temporal client or development-room demo does not satisfy this release.

## Merge and handoff

- [x] Owner resolved P04-W and validated P04-A/N/Q/P. The ADRs and plans record timings, capacity and platform support.
- [x] Phase 04 delivered distributed operation, fixed counts, optional realtime and coordination autoscaling and failure handling.
- [x] The final [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/49260768107) passed. [PR #641](https://github.com/cloud-native-aixmarseille/pleey/pull/641) records measurements for an earlier candidate. Each new revision requires separate capacity qualification.
- [ ] The release artifacts include passing P04 evidence for their exact source revision.
- [x] Installations can disable the capabilities that require external storage, Temporal, Valkey or cluster controllers.
- [x] Phase 05 extends ordinary-job autoscaling and operational evidence without replacing handover, routing or controllers.

Integration reference: [Temporal Worker Versioning](https://docs.temporal.io/production-deployment/worker-deployments/worker-versioning). Native versioning availability does not establish Pleey workflow/activity compatibility until the gates above pass.
