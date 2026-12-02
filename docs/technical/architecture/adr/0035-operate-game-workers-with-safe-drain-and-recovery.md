# ADR 0035: Operate game workers with safe drain and recovery

- Status: Proposed
- Proposed date: 2026-11-23
- Accepted date: N/A
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: Planned, single-worker recovery in Phase 02, distributed operation in Phase 04 and extended operations in Phase 05; production qualification and formal adoption remain pending.

## Context

The [official Nest module audit](./0039-separate-management-and-game-runtimes-in-one-workspace.md#official-nest-module-audit) prompted comparison with native durable workflows. The owner reaffirmed Temporal in P04-W on 2026-12-01 after reviewing the verified alternative and deployment trade-offs recorded below. This introduces no second coordination engine or change to handover/recovery guarantees.

One realtime process hosts several parties. Adding processes supplies capacity but does not move resident rooms; removing a process must preserve durable outcomes and reconnect clients to the same logical party. Waiting for every party to finish is not an acceptable routine scale-down strategy.

## Decision

### Responsibilities and capacity

Application/runtime code owns party identity, committed state, exclusive ownership, handover, reconstruction and authorized reattachment. Infrastructure owns worker lifecycle, desired counts, resources, routes, shutdown budgets and autoscaling. Connect them through lifecycle operations with framework-free input/result contracts carrying instance identity, admission state, capacity, operation progress and completion evidence. Backend implementation classes may use Nest injection metadata under [ADR 0042 B16](./0042-review-backend-feature-and-runtime-boundaries.md#b16-nest-dependency-injection-boundary-validated-2026-12-02); platform and workflow SDK behavior stays in adapters.

Use native Colyseus placement/discovery, [ADR 0032's durable ownership and fencing](./0032-persist-game-commands-and-fence-runtime-ownership.md#ownership-and-fencing), and Temporal for distributed operation progression. Keep stable party/session identity; a browser WebSocket may close and reconnect when its owner changes. No separate realtime gateway is required to preserve the socket itself.

Development Compose runs two realtime workers with PostgreSQL and distributed parties enabled. Production supports fixed counts and independently scaled roles. A party is not a process or Pod; a single large party must fit a suitable worker.

Spare capacity is configurable, without a mandatory permanent N+1 fleet. Before optional scale-down, verify that the final remaining fleet can absorb affected parties. Temporary surge may support replacement but cannot prove that a smaller final fleet has sufficient capacity. Defer unsafe removal automatically and expose its reason.

New capacity receives native placements. Do not continuously redistribute healthy parties merely because workers were added. Allow bounded selective handovers for sustained worker pressure when suitable destination capacity exists; use measured thresholds/stabilization and avoid oscillation. Missing metrics are not zero load.

### Planned handover

1. Close new placement/admission on the retiring instance and establish a durable operation for its current incarnation. Existing parties continue while destination preparation runs.
2. Use eligible native Colyseus workers to prepare reachable routes, inactive rooms and required versioned content. Bound simultaneous transfers, temporary overlap and abandoned preparations. A prepared destination cannot advance gameplay, accept player mutations or disclose state.
3. Once preparation is ready, quiesce the source, freeze remaining answer time and settle queued/in-flight mutations through the existing authoritative lane. Persist final phase, answers, scores, memberships, controller generations and transfer progress. Refresh mutable destination state from this committed boundary.
4. Transfer exclusive durable authority, activate the destination and establish readiness. The old owner stops writes and publication. Short database transactions protect the transition; never hold SQL locks across room creation, network calls or browser reattachment.
5. Browsers resolve the current owner, reattach under current identity/membership/controller checks and reconcile uncertain answers. Recovery cannot depend on receiving a final notification from the old socket.
6. Dispose transferred source rooms and verify that the exact source is drained before releasing optional removal. Recheck incarnation, operation generation, current removal intent and final-fleet capacity. A canceled operation cannot restore old authority after a committed transfer.

A drained instance has no executable resident room, pending seat, queued/in-flight mutation, ownership lease/write authority or pending post-commit projection. Former active parties have verified successors; naturally completed parties need none. A hook return, successful remote call or in-memory flag is not durable handover proof.

For a previously running party, start a bounded reattachment window only after the successor has current authority, a reachable route and fresh state. Resume early when every eligible controlling participant connected immediately before cutover has reattached and is ready, otherwise when the window expires. Exclude participants who left/lost eligibility, previously disconnected players, observer tabs and the host screen from this barrier. Tie readiness to the current operation/controller generation, not only native socket connectivity.

Preserve remaining answer time; already paused parties stay paused. Late players may miss time after automatic resumption. Source retirement does not wait for this destination-side window or every browser. The window length and readiness integration remain to qualify.

### Failure recovery

Before planned deletion, insufficient capacity or uncertain completion defers optional removal. If termination has already begun, join the same idempotent drain within the remaining shutdown budget. A grace period is finite and a hook may not run at all.

Abrupt loss, OOM, node failure or incomplete transfer at termination follows [ADR 0032's crash policy](./0032-persist-game-commands-and-fence-runtime-ownership.md#worker-failure-recovery): reconstruct automatically, remain paused until the host continues and exclude an unclosed interrupted round from scoring. Previously completed rounds and acknowledged answers remain durable.

Reconcile the latest committed owner and operation evidence after source/destination failure. Only verified successful handover permits automatic continuation. Losing a retired source after completed transfer does not interrupt its successor; losing that successor is a new failure. Routine scale-down must not deliberately rely on crash recovery.

### Temporal coordination

Use self-hosted Temporal and its TypeScript SDK only when distributed parties are enabled. Workflows represent bounded preparation, handover and recovery operations, not answers, clocks or an entire party lifetime. Temporal owns progression, waits and retries; PostgreSQL owns party authority, outcomes and reconciliation facts.

Execution separation was validated in P04-Q on 2026-12-01. Use a dedicated short pg-boss start-delivery consumer pool with the ordinary-worker image, a Temporal coordination task queue consumed by `backend-coordination`, and a separate preparation activity queue consumed by eligible `backend-realtime` instances. Run `backend-fleet-control` separately for platform inventory, routes and lifecycle calls. Configure polling/concurrency and resource budgets for these distinct responsibilities, and bind their adapters to the shared application contracts. Consumer separation protects available execution slots; it does not eliminate shared CPU, network or database contention. Qualify those budgets under ordinary-job backlog and the approved party load. Distributed-off installations start none of these coordination consumers or fleet-control processes.

Commit operation intent and its native pg-boss start-delivery job in one application transaction. A short relay handler rechecks eligibility and calls Temporal outside that transaction with an operation-derived workflow ID. Complete delivery after accepted start or verified prior acceptance of that same operation, not after the whole workflow finishes.

Configure running-conflict and completed-execution reuse policies explicitly. Duplicate delivery must neither terminate an existing operation nor repeat a completed effect. Workflow-history retention limits deduplication, so application operation/effect guards remain necessary across retries and restore. Preserve accepted-for-delivery, started and terminal outcomes; exhausted retries or job retention cannot silently discard accepted work. Keep relay capacity separate from long processing jobs and enable it only with distributed parties.

A dedicated preparation activity queue is consumed by eligible realtime instances with a ready native matchmaker. Use Colyseus room creation and suitable remote room calls; do not create a second placement registry. Qualify remote-creation fallback, draining/capacity races and route readiness. A retiring process must not accidentally create its successor locally. Retiring realtime instances stop accepting new preparation activities.

Keep dispatch and room creation before the gameplay pause, and avoid a separate activity between every critical cutover action. Healthy source parties continue if Temporal/preparation is delayed. Activities reconcile committed effects after uncertain results; engine completion or timeout cannot replace the ownership fence or stop a late external effect.

Startup and bounded Temporal-scheduled reconciliation find expired ownership and unfinished operations without browser activity or a message from the lost source. Use native retries and durable operation facts, not a parallel custom workflow engine. Cadence, budgets and exact integration remain qualification items.

### Lifecycle application contract

Validated in P04-A on 2026-12-01 with the explicit requirement to preserve [Clean Architecture and SOLID boundaries](./0039-separate-management-and-game-runtimes-in-one-workspace.md#clean-architecture-contracts). Provide separate application use cases for lifecycle inspection, beginning a drain, canceling a drain and reconciliation. Their immutable inputs identify the installation, worker incarnation, operation and expected generation where applicable; their results distinguish observed progress, accepted intent, deferred work and verified completion. A successful transport response is not permission to remove a worker.

Keep party-safety decisions and conditional operation transitions in the shared domain/application implementation. Use narrow application-owned interfaces for required durable operations, worker control, inventory and route effects, with only the collaborators each use case needs. Reuse existing ownership, command and recovery contracts. The infrastructure persistence implementation owns atomic updates and job acceptance; network effects remain outside its transaction. Retry or cancellation must reconcile current durable evidence and cannot resurrect an old owner or affect a replacement worker.

Compose/Kubernetes adapters, loopback handlers and Temporal activities map their native requests/results to these contracts. They do not duplicate drain rules or call a sibling role's private implementation. Bind adapters in Nest composition; keep native workflow scheduling, room placement and platform replica control with their selected owners. Enforce package/layer dependencies through the approved architecture lint, and verify shared safety behavior plus the actual platform effects at the appropriate test layer. This introduces explicit ports and mappings for the supported integrations, not a generic fleet, repository or workflow framework.

### Lifecycle records

The owner validated these names and responsibilities in P04-N on 2026-12-01:

| Application name | SQL table          | Responsibility                                                                                                                                  |
| ---------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `WorkerInstance` | `worker_instances` | One realtime process incarnation, with immutable identity and its platform/version references; a restarted process has a new identity           |
| `PartyTransfer`  | `party_transfers`  | One party movement, retaining source/destination incarnations, expected ownership generation, operation progress and committed outcome          |
| `WorkerDrain`    | `worker_drains`    | One drain operation for one exact worker incarnation, retaining removal/cancellation intent, related transfers and verified completion evidence |

These records support idempotency, stale-command rejection and reconciliation. `PartyOwnership` remains the canonical authority record; Colyseus remains responsible for room discovery and placement, and platform adapters supply actual inventory. A stored worker or completed transport request does not prove current liveness or removal eligibility. A transfer may also serve the already approved selective movement outside a drain; natural party completion needs no transfer. Draining a worker never means deleting a party or its retained history.

### Fleet control

Deploy a dedicated optional `fleet-control` entrypoint/image in the same backend codebase, using Nest standalone composition. It observes actual workers, reconciles owned routes and connects platform removal intent to the existing lifecycle boundary. It carries no browser traffic and is neither a room directory nor a workflow engine.

Initially run one active fleet controller per installation, automatically restarted. Do not overlap route publishers during replacement. Reconcile actual inventory and durable operations on startup. Controller loss may delay new routes, planned removal and recovery requiring route registration; existing reachable parties continue, and already dispatched Temporal work retains its own recovery. Additional active replicas require a separately reviewed single-writer contract. Missing inventory must defer destructive reconciliation.

| Boundary                                 | Selected integration                                                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Kubernetes inventory and owned resources | Official `@kubernetes/client-node`, native list/watch/informer, Service/Pod APIs and custom-resource APIs for HTTPRoute/CloneSet       |
| Kubernetes worker control                | The same client's `Exec` API runs the bundled Node control command in the exact target container                                       |
| Single-host Compose inventory/control    | Official Docker/Compose CLI, machine-readable inspection and `docker exec` by full container ID, fixed argument arrays without a shell |
| Live process control                     | A bounded loopback-only lifecycle interface inside the realtime process, called by the bundled command and native hooks                |

Only fleet control receives platform credentials. Use explicit namespace-scoped Kubernetes resources/verbs without cluster-admin or replica-count control. Ordinary game and coordination workers receive none. RBAC does not restrict exec to one command or enforce label ownership; the namespace and shared network namespace remain trust boundaries. Docker daemon access is broad, and a read-only socket mount does not restrict API methods.

Requests contain installation identity, actual process incarnation, operation identity and generation. Verify Pod UID/container identity and worker startup identity, not only names or replica numbers. Repeated calls reconcile the same operation; stale calls cannot drain a replacement, reopen admission or release its gate. A second command process does not share the live worker's memory, hence the local interface. No shell or `curl` command is required in the hardened worker image.

Keep platform clients, DTOs, execution and transport in infrastructure/composition. Application inputs remain framework-free. Fleet reconciliation does not duplicate Temporal progression or native replica controllers. Distributed-off installations retain only the minimal startup/shutdown adapter.

### Kubernetes lifecycle and autoscaling

P04-P packaging was owner validated on 2026-12-01 through [ADR 0041's P01-H chart ownership choice](./0041-rebuild-helm-delivery-with-explicit-ownership.md#owner-validation). Shared controllers/CRDs have a separate installation lifecycle, with tested upstream setup and reuse; the Pleey application chart owns its workload/custom-resource instances and integration. The Phase 04 release extends that rebuilt foundation.

Use the following reference integrations when distributed parties are enabled:

| Responsibility                                     | Selected owner                                                                                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Realtime workload and planned before-deletion hook | OpenKruise CloneSet                                                                                                                                               |
| Realtime routes                                    | Gateway API/Traefik with per-worker Service/HTTPRoute reconciliation under [ADR 0031](./0031-use-colyseus-for-authoritative-gameplay.md#coordination-and-routing) |
| Coordination-worker code-version rollout           | Official Temporal Worker Controller                                                                                                                               |
| Optional demand-based replica counts               | Kubernetes HPA with Prometheus Adapter                                                                                                                            |

The fleet adapter observes CloneSet removal intent, starts/joins the durable drain and releases the hook only after verified completion for the current incarnation and intent. Keep source routing/service available during preparation while new admission is closed. Qualify canceled deletion, renewed demand, hook rearming and races. Direct deletion/eviction may bypass planned gates and still needs bounded termination and crash recovery.

One actor owns each replica count: HPA when enabled, configured counts otherwise. Controllers retain their distinct workload/version responsibilities. Helm/GitOps must not compete with active autoscalers. Reuse compatible cluster-owned controllers, CRDs, metrics services and certificate facilities; document prerequisites, permissions and webhook TLS. Do not remove shared resources on Pleey uninstall or require cert-manager specifically.

Fixed counts need no autoscaling metrics infrastructure. Distributed-off installations need neither OpenKruise nor Temporal Worker Controller. Neither controller proves that the other role is drained. Select shutdown, surge, disruption and stabilization settings from actual behavior; a PodDisruptionBudget is not protection from every deletion or failure.

### Compose lifecycle

Support configured replica counts with automatic safe growth, reduction and compatible replacement on single-host Compose. The user or external automation selects desired counts; no person must drain individual workers. This program does not supply a Compose demand-based autoscaler or claim qualified Swarm support.

Use the official Compose CLI and native `pre_stop` gate, with a qualified release that runs hooks on the required stop/replacement paths and leaves a healthy source running if its hook fails. Compose selects containers; each hook verifies its actual process and current removal intent. Do not predict selection from replica-name order.

Prepare eligible destination capacity before a replacement path whose hook runs before its successor is created. Preserve source routes through handover and retire them afterward. Serialize conflicting desired-count changes, bound concurrent removals against final-fleet capacity and retry deferred operations automatically. A completed old drain cannot authorize removing a restarted incarnation.

After interrupted CLI execution, inspect actual containers, routes and operations before retrying; a nonzero exit does not prove that no earlier action completed. Keep successfully drained sources closed to admission until removal, and rearm safely if cancellation permits them to serve again. Forced kills, direct Engine stops and host loss retain bounded shutdown/crash semantics. Scale-to-zero and whole-installation maintenance are separate from this live-party handover contract.

### Coordination releases

Use native Temporal Worker Versioning with Pinned behavior for bounded coordination workflows. Keep one evolving source implementation; retain older executable builds in immutable release images while unfinished operations need them. Required versions can run in replacement containers, without keeping original Pods alive.

Prepare and verify a new version, promote it for new operations, and retain compatible old capacity until native retirement evidence and supported recovery uses permit removal. Multiple old versions may remain necessary during failures. Do not discard work to finish an upgrade or silently substitute AutoUpgrade. Insufficient overlap capacity defers optional upgrades or uses the approved maintenance procedure after safely resolving work.

Use the Temporal Worker Controller on Kubernetes and supported native release APIs/CLI on Compose. Qualify separate realtime activity queues, shared schema/application contracts and version routing; pinning workflows does not automatically pin every activity consumer. Version rollback cannot undo committed effects. These controls do not apply to ordinary pg-boss consumers or the entire realtime fleet.

### Ordinary workers and scaling signals

HTTP and ordinary-job replicas have independent resource and database pool budgets. Ordinary workers use pg-boss's native bounded shutdown/retry/expiry path: stop polling, settle active work within budget and recover unfinished accepted work. Do not wait for the whole queue to empty or transfer running functions. Bound and terminate media subprocesses, reject obsolete publication and reconcile uncertain external effects. Stop PGlite consumers before closing its shared database client.

Use HPA/Prometheus Adapter for optional Kubernetes autoscaling with separate workload signals:

| Role                                        | Initial signals and constraints                                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Realtime, Phase 04                          | Active room and connection occupancy against tested capacity, plus CPU; count hosts/observers and account for disconnected state/reconnect bursts |
| Coordination, Phase 04                      | Pending work and occupied execution capacity, scoped to the actual deployment/code version; an empty queue does not mean no active work           |
| Ordinary PostgreSQL job consumers, Phase 05 | Ready backlog and active work per configured pool; qualify wait age and saturation; exclude future jobs, retained totals and terminal failures    |

Reuse existing OpenTelemetry and native pg-boss statistics. Deduplicate database-wide queue observations emitted by several consumers, preserve source freshness and bound recorded-statistics retention. A fresh scrape of stale cached counts is not fresh demand. Do not scan job tables on every metric observation.

Keep at least one consumer per enabled ordinary-job pool; scale-to-zero is not selected. Ordinary consumers use Kubernetes Deployments, without OpenKruise or Temporal Worker Controller. Preserve separate delivery/processing capacity and total connection budgets. Missing, stale or partially absent metrics cannot mean zero demand. Bound growth by tested resources; extra processes cannot divide one oversized party or instantly absorb a synchronized burst.

#### Ordinary-worker metric source review

P05-M was owner validated on 2026-12-01. Use native persisted pg-boss queue snapshots for ordinary-worker autoscaling, with bounded retention and one narrow infrastructure mapping into the existing OpenTelemetry/Prometheus Adapter path. Native pg-boss monitoring owns counting and snapshot maintenance. Keep autoscaling observations outside business entities/use cases; do not introduce a custom statistics table, scheduler, queue engine or leader-election service.

Read the latest undownsampled snapshot for each configured queue, retaining its ready count, active count and source capture time together. Deduplicate observations of the same installation/database/queue before aggregating a pool. A pool observation is complete only when all its configured queues have valid source observations; its freshness cannot exceed its oldest constituent. Future jobs, blocked jobs, retained history and terminal failures do not count as immediately runnable demand. Bound labels to installation, configured pool/queue and metric kind, without job/user/party identifiers.

Preserve the distinction between an observed empty queue and unknown demand. Reject stale, missing or implausibly future source timestamps; exporter timestamps cannot refresh them. An unavailable demand signal must prevent metric-driven reduction, while other valid signals may still justify growth. Fixed-count installations require neither these persisted autoscaling observations nor Prometheus services. Autoscaled installations accept periodic statistics writes, bounded history and measurement delay; cadence, retention, freshness limits and scaling targets require load evidence.

Primary documentation and release source checked on 2026-12-01:

- [pg-boss 12.40.0 queue statistics](https://github.com/timgit/pg-boss/blob/12.40.0/docs/api/queues.md#getqueuestats-name-options) expose counts and `capturedOn`; [native constructor settings](https://github.com/timgit/pg-boss/blob/12.40.0/docs/api/constructor.md#persistqueuestats) provide `persistQueueStats` and `queueStatRetentionDays`. Use bounded reads of recorded snapshots, without forced recounting or downsampling for scaling decisions.
- [Native OpenTelemetry metrics](https://github.com/timgit/pg-boss/blob/12.40.0/docs/opentelemetry.md#metrics) already expose queue gauges from cached counts without querying on observation. They remain useful diagnostics, but that documented gauge alone does not provide the source-age contract required here. The selected integration adds only the missing observation mapping, without duplicating native counting.
- [The native supervisor](https://github.com/timgit/pg-boss/blob/12.40.0/src/boss.ts) persists snapshots only for queues whose counts the pass updated. [Kubernetes HPA](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/#algorithm-details) skips reduction when a required metric cannot be fetched, but can still grow from another valid metric. Pleey must prove that its adapter actually exposes stale/partial demand as unavailable.

The alternative is relying on cached native gauges alone. It avoids snapshot persistence, but does not establish when the database counts were collected. Writing a separate counting/coordination subsystem would duplicate pg-boss responsibilities. These are source/documentation findings, not a completed multi-exporter, HPA or performance qualification.

#### Ordinary-worker pool configuration review

P05-P was owner validated on 2026-12-01. Extend the configured pools already selected in P03-Q and the dedicated start-delivery pool selected in P04-Q. Use named entries under `backend.roles.worker.pools`: each entry owns its queue bindings, per-process concurrency/database budget, resources and either fixed replicas or optional autoscaling bounds. A separately deployed PostgreSQL pool maps to one Deployment, with an HPA only when enabled, using the same `backend-worker` image and existing handlers. These are groups of interchangeable job consumers, not product profiles, new executable packages or one process per job.

Introduce the final pool configuration boundary with Phase 03's fixed pools; Phase 04 adds its start-delivery binding and Phase 05 adds the optional autoscaling settings/resources. Do not rename or replace earlier bindings, handler interfaces or Deployments to enable scaling. Normalize pool execution settings once in composition/configuration, validate known queues and capability availability, and pass native pg-boss options through infrastructure. Domain/application handlers receive their existing business inputs, without Helm, replica or autoscaler types.

Assign each enabled queue to one pool definition in the installation, with any number of replicas sharing that definition. This prevents competing pool targets from both treating the same backlog as exclusively theirs. Reject unknown/overlapping queue bindings, enabled queues without a consumer pool and contradictory replica modes before activation. Preserve reserved short-work capacity and the dedicated coordination-start pool; do not combine heavy processing with those consumers merely to reduce deployment count. Validate total connection budgets against maximum replicas and rollout overlap, including other roles sharing the database server. Derive resource/concurrency values from measured workloads.

Compose retains configured counts for the same bindings; PGlite retains bounded consumers in one combined owner without separate replicas. Disabled capabilities start no associated consumers. The cost is more workload configuration and potentially several Deployments; operators can size and scale expensive processing independently while keeping one artifact and one handler implementation. A single shared pool would reduce settings but would lose the already selected capacity isolation. No new Nest module, queue wrapper or configuration framework is proposed.

### Backup and restoration

Use native database tools or an installation's existing backup system. Pleey supplies tested procedures without mandating another backup service, scheduler or S3 dependency. Deployment owners choose destination, schedule, retention and rehearsal cadence; recommend a recoverable copy outside the application host.

Recovery sets include release/schema identity, completion status and all required stores: application/pg-boss state, referenced objects and unfinished media/import inputs when present, and Temporal persistence/visibility for distributed parties. Protect referenced immutable objects from collection during backup. A failed new backup must not delete the last recoverable set. Rehearse mismatched store points, accepted-but-undelivered work and uncertain external effects; engine history is not permanent product history.

Restoration chooses a historical recovery point and may lose later accepted work. Apply [ADR 0034's explicit recovery decision](./0034-release-complete-self-hosted-production-versions.md#upgrade-and-recovery). Before restored public admission or transfer polling:

1. Invalidate restored native sessions, room seats and one-time reset/verification capabilities.
2. Terminalize nonterminal transfers as `RESTORE_INVALIDATED` or `RESTORE_INVALIDATED_PARTIAL`, retaining only ownership steps committed in the restored database.
3. Require fresh registered-account authentication and fresh proof for a new transfer.
4. Reconcile guest cleanup using current time; never recreate guest credentials from participant history.

Ordinary restart with intact current data does not apply this disaster-restore logout. Do not repeat already committed effects or revive obsolete authentication deliveries just because an older queue state was restored. Backup retention remains explicit; live deletion does not erase old backups immediately.

### Diagnostics

Keep basic logs and health available without a collector. External diagnostic export and collector provisioning are off by default for new installations; preserve existing settings on upgrade. Offer upstream OpenTelemetry Collector Contrib through Compose and the official Helm chart, or use an existing compatible OTLP endpoint. Do not silently provision a complete monitoring stack or claim retention without a destination.

Keep export nonblocking with native bounded batching, retries and timeouts. Collector failure cannot block gameplay/startup/safe shutdown; diagnostics may be dropped when buffers fill. Enabled autoscaling separately requires its fresh metrics path even when external diagnostic export is off.

Observe command/commit latency, ownership, recovery/drain, queue outcomes, release/backup state and guest-cleanup backlog/deadlines. Track event-loop delay, memory, connection budgets, PostgreSQL churn, autovacuum, index health and WAL. Keep labels bounded and omit user/session/party identifiers and private payloads. Guest-heavy traffic alone does not justify routine `VACUUM FULL`, partitioning or sharding.

### Operational release package review

P05-O was owner validated on 2026-12-01. Maintain diagnosis/recovery runbooks in the existing technical documentation and reproducible load/restore scenarios in the existing qualification harnesses, versioned with the application release. Reuse native engine/platform commands, application health/logs and the selected OpenTelemetry path. No new Pleey operations application, mandatory dashboard, backup service or diagnostic controller is proposed.

Each supported procedure identifies its symptom, relevant evidence, prerequisites, bounded action and success/failure outcome. Cover stale demand, exhausted capacity, database/storage contention, failed jobs, drain deferral and restore reconciliation. A growing queue alone must not trigger advice to add consumers when the bottleneck is the database or destination service. Commands must match the released image/configuration and work without optional external diagnostic export where that mode is supported.

Extend the earlier phases' isolated qualification scenarios for mixed job/game load, scale changes and recovery with accepted work. Record hardware, network, capabilities, versions/digests, configuration, workload, observed limits and relevant failure timing with the release evidence. Reuse sufficient coverage and native tools; avoid a second test framework, deployment engine or one test per runbook paragraph. These experiments run against isolated test installations, not an operator's production data.

The trade-off is maintaining tested procedures and using command-line/existing monitoring tools for diagnosis instead of building a dedicated interface. Backup schedules, retention destinations and acceptance of a historical restore point remain installation-owner choices under the already validated recovery policy. Phase 05 extends operating evidence; earlier phases must still ship working diagnostics and recovery when they introduce each feature.

### Recovery acceptance targets

| Scenario                                 | Initial release target and measurement boundary                                                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Brief network loss or browser resumption | p95 within 3 seconds from usable network/browser execution returning to authorized fresh usable state                                              |
| Planned handover                         | p95 within 3 seconds for both shared source-quiescence-to-resumption pause and each eligible controller's interruption until usable state/controls |
| Unexpected realtime-worker loss          | p95 within 15 seconds from failure injection, including detection/takeover, to reconstructed paused state and usable host continuation controls    |

Prove both [approved load profiles](./0032-persist-game-commands-and-fence-runtime-ownership.md#capacity-and-responsiveness) with declared hardware/network, healthy dependencies and suitable reachable capacity. Report the 200-player party separately, plus p99, maxima, failures and timeouts without dropping slow/failed recoveries. Measure preparation and source retirement separately. These are p95 acceptance gates, not hard bounds or current performance claims. Capacity provisioning and dependency outages require separate degraded-case reporting.

## Consequences and implementation gates

Native room placement, durable fencing and Temporal reduce duplicated infrastructure behavior, but moving live parties still requires Pleey-specific correctness and authorization. Distributed operation adds controllers, version overlap, privileged fleet integration and route management; a single-realtime installation avoids them and accepts interruption.

Phase 04 must prove the complete path on actual Compose and Kubernetes: growth/reduction/replacement, hook refusal/retry/cancellation, stale incarnations, controller restart, route lifetime, source/destination failure, no-browser recovery, uncertain starts/effects, abandoned preparation, schema/version overlap and both load profiles. Phase 05 extends ordinary-worker scaling and sustained operations. Earlier phases qualify ordinary jobs, backup and no-collector operation as they introduce those dependencies. Phase 02 supplies automatic local reconstruction through the same recovery use case; Phase 04 adds Temporal cross-worker progression, not another implementation of gameplay recovery.

Lease periods, readiness windows, metrics thresholds, resource/pool limits, exact maintained versions and termination budgets remain to measure. No prototype or upstream feature description substitutes for these release gates. If a selected integration cannot meet them, reopen that choice rather than weakening continuity or adding an unreviewed generic controller.

## Native workflow comparison for P04-W

Reviewed and owner validated in P04-W on 2026-12-01 after the official Nest module audit. Retain Temporal for distributed-party coordination because the approved design includes automated workflow-version rollout and retirement, while keeping Temporal absent when distributed parties are disabled. The choice concerns the complete operating model, not Nest's ability to persist or dispatch work.

| Requirement                         | `@nestjs/workflows`                                                                                                           | Temporal                                                                                                                                                   | Consequence for Pleey                                                                                                                             |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Required services                   | Native store uses the existing application PostgreSQL database; no workflow server                                            | Separate Temporal service and native persistence/visibility stores, with the approved option to share a PostgreSQL server                                  | Nest reduces deployed services and eliminates Temporal backup/schema responsibilities.                                                            |
| Atomic operation acceptance         | Starts/signals can join the native Drizzle transaction                                                                        | The existing pg-boss delivery job bridges the application transaction to Temporal's API                                                                    | Nest could remove the Phase 04 start relay; ordinary pg-boss jobs would remain unchanged.                                                         |
| Durable progression                 | Journaled steps, waits, signals, retries, cancellation and versions                                                           | Native workflows, signals, timers, activity retries and versioning                                                                                         | Both provide the needed orchestration primitives; neither replaces party fencing or idempotent application effects.                               |
| Work on eligible realtime instances | Named, explicitly versioned child workflows can run where their implementation is registered                                  | Dedicated activity task queue polled by eligible realtime instances                                                                                        | Native Nest dispatch is viable. It would change the preparation integration to child workflows, without inherently requiring a custom RPC engine. |
| Unfinished old executions           | Workers claim registered workflow versions; old/new executable images can coexist                                             | Pinned workflow executions use retained deployment versions                                                                                                | Both can preserve old code without keeping original Pods alive or maintaining duplicate implementations in the current source tree.               |
| Automatic version lifecycle         | Instance inspection is available, but no equivalent deployment controller was identified in the reviewed official module/docs | Official Worker Controller supplies Kubernetes version rollout, routing and drained-version retirement; native APIs/CLI cover other deployment integration | A Nest replacement needs an explicitly reviewed deployment/retirement strategy, not just a module substitution.                                   |
| Operations and responsiveness       | Application-database journals, worker polling/leases and inspection APIs                                                      | Service history/visibility, task queues and worker-deployment tools                                                                                        | No performance winner was measured. Preserve the same handover, crash, load and effect-safety gates.                                              |

The [native workflow documentation](https://docs.nestjs.com/reliability/workflows) covers stores, child workflows and version coexistence. Inspection of published `@nestjs/workflows` 0.0.5 confirmed that a caller can start a named workflow it does not register when it supplies an explicit version. The [official Temporal activity contract](https://docs.temporal.io/activities) covers task-queue dispatch; the [Worker Controller](https://github.com/temporalio/temporal-worker-controller) documents self-hosted support, automatic version lifecycle and generally available status. That upstream status is not Pleey deployment qualification.

An isolated disposable probe used Node 26.13.1, Nest common/core 12.6.3, `@nestjs/workflows` 0.0.5, `@nestjs/drizzle` 0.0.2, Drizzle 0.45.4 and PGlite 0.6.1. Three separate Nest contexts shared one embedded client under explicit external ownership. The coordinator started a version-1 child absent from its own context; a version-2-only worker did not claim it; a version-1 worker completed it and the parent resumed. Repeating the completed start identity did not rerun the synthetic effect. The probe passed and its temporary files were removed. Manual worker draining, shared-process PGlite and a synthetic effect do not prove separate-process failure recovery, PostgreSQL concurrency, Colyseus integration, clock-skew tolerance, production latency or Kubernetes rollout.

The validated Temporal choice accepts additional infrastructure to reuse native deployment/version controls. The Nest alternative would require a replacement operating model for version availability, retirement, status/recovery access and deployment automation, so it is not introduced in this program. Keep one coordination engine and the approved Phase 02/03 pg-boss foundation. The isolated probe is not a production benchmark; a future engine change requires an explicit ADR review and coordinated updates to service requirements, release handling and implementation plans.

## References

- [Colyseus scalability](https://docs.colyseus.io/scalability)
- [Colyseus matchmaker](https://docs.colyseus.io/matchmaker)
- [Temporal Worker Versioning](https://docs.temporal.io/production-deployment/worker-deployments/worker-versioning)
- [Temporal Worker Controller](https://docs.temporal.io/production-deployment/worker-deployments/kubernetes-controller)
- [Kubernetes JavaScript client](https://github.com/kubernetes-client/javascript)
- [OpenKruise CloneSet](https://openkruise.io/docs/user-manuals/cloneset)
- [Compose lifecycle hooks](https://docs.docker.com/compose/how-tos/lifecycle/)
- [Kubernetes HPA](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/)
- [Prometheus Adapter](https://github.com/kubernetes-sigs/prometheus-adapter)
- [OpenTelemetry Collector Helm chart](https://opentelemetry.io/docs/platforms/kubernetes/helm/collector/)
