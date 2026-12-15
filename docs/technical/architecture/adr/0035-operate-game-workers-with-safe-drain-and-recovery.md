# ADR 0035: Operate game workers with safe drain and recovery

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) introduced single-worker recovery. [PR #641](https://github.com/cloud-native-aixmarseille/pleey/pull/641) added distributed handover and recovery. [PR #645](https://github.com/cloud-native-aixmarseille/pleey/pull/645) extended scaling and operations.
- Production scope: [ADR 0043](./0043-require-postgresql-for-production-persistence.md) supersedes the persistent PGlite provisions below. Production requires PostgreSQL.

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

The Phase 04 implementation uses existing native room/connection occupancy
against the configured worker budgets for this selective path. The candidate
policy requires at least 90% occupancy for 30 seconds of fresh, complete
observations. It admits one optional transfer at a time, requires the destination
to remain at or below 75% of both budgets, and waits 60 seconds after any
transfer before considering another optional move. A gap, stale observation,
changed incarnation/generation or controller restart restarts stabilization.
Pending drains or recovery take precedence. These initial constants require
native qualification; they do not claim CPU or memory pressure measurement.

The existing fleet inspection supplies per-room demand; it is not another
placement registry. Parties' application/domain code decides pressure relief.
Its persistence adapter checks current worker/ownership identities and unfinished
operations under the existing lock order, then commits one ordinary
`PartyTransfer` and its pg-boss delivery together. A planned transfer without a
drain represents this selective path. Colyseus still chooses its destination,
with the lower destination occupancy limit checked again during local room
reservation, including native placement fallback. Transfers reuse the same
Temporal progression, fencing, browser continuation and cleanup as a drain.

Connection budgets apply to joins as well as room creation. Native Colyseus
adds a joining client to its room before invoking `onJoin`; the synchronous
process check includes those pending joins and prepared-room reservations.
After source quiescence, cutover refreshes the destination's reservation from
the settled source connections before transferring SQL authority. A refusal
keeps the original authority and permits retry. No database lock spans this
native RPC. Worker budgets may be configured below the release qualification
profile; a small configured budget limits that installation's accepted load.

Use the native Colyseus placement callback to filter ready, compatible destinations
with room/connection capacity, excluding the source. Compare two randomly sampled
eligible processes by connected/reserved seats, then room count. This avoids
concurrent creators all choosing the same stale minimum; it does not reserve
capacity or replace the destination's synchronous admission check. Native room
listings supplement throttled process counters. Colyseus remains the only
placement and room-discovery registry. The workstation run that concentrated six
of eight preparations on one worker motivated this implementation refinement on
2026-12-12; the capacity evidence below records its qualification. See the
[Colyseus placement extension](https://docs.colyseus.io/server#select-process-id-to-create-room)
and the established
[two-choice balancing pattern](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#random).

### Planned handover

1. Close new placement/admission on the retiring instance and establish a durable operation for its current incarnation. Existing parties continue while destination preparation runs.
2. Use eligible native Colyseus workers to prepare reachable routes, inactive rooms and required versioned content. Bound simultaneous transfers, temporary overlap and abandoned preparations. A prepared destination cannot advance gameplay, accept player mutations or disclose state.
3. Once preparation is ready, quiesce the source, freeze remaining answer time and settle queued/in-flight mutations through the existing authoritative lane. Persist final phase, answers, scores, memberships, controller generations and transfer progress. Refresh mutable destination state from this committed boundary.
4. Transfer exclusive durable authority, activate the destination and establish readiness. The old owner stops writes and publication. Short database transactions protect the transition; never hold SQL locks across room creation, network calls or browser reattachment.
5. Browsers resolve the current owner, reattach under current identity/membership/controller checks and reconcile uncertain answers. Recovery cannot depend on receiving a final notification from the old socket.
6. Dispose transferred source rooms and verify that the exact source is drained before releasing optional removal. Recheck incarnation, operation generation, current removal intent and final-fleet capacity. A canceled operation cannot restore old authority after a committed transfer.

The initial drain policy permits two simultaneous party transfers, including
destination reattachment. Reconciliation fills freed slots atomically with their
durable start delivery. Waiting parties continue on the source; cancellation,
unknown capacity or pending recovery prevents starting another transfer. This
bounds reconnect bursts at the cost of a longer total drain. It does not delay a
party's transfer until that party ends. The persistence adapter locks only
untracked candidate ownership rows when slots are available, preserving the
ownership-before-transfer lock order of already running handovers.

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

After successful planned destination activation, the application requests a prompt
native source disconnect through the existing authorized Colyseus room RPC. Its
bounded failure does not undo activation or establish source settlement. Fleet
reconciliation still verifies actual source cleanup before authorizing removal.
This keeps a platform command out of the normal client-notification path while
preserving recovery when the notification or its acknowledgement is lost.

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

## Phase 04 qualification, 2026-12-12

The following evidence records the implemented candidate, not an unconditional
release guarantee. The final Kubernetes run, published-artifact CI and inherited
physical-device release review remain open. Local capacity measurements use the
workstation requested by the owner; they do not waive any approved timing gate.
Release dispatch requires the latest successful `capacity/workstation` status
and an evidence URL on the exact source commit. Automatic correctness CI remains
independent; an absent or failed workstation result prevents release planning.

### Persistence and runtime decisions

Production Compose uses a `postgres` bootstrap administrator, a restricted Pleey
owner and a separate Temporal owner with two databases. A PostgreSQL 19 rehearsal
verified that neither application role could connect to the other's databases.
PostgreSQL forbids demoting its original bootstrap superuser. Existing Compose
data therefore uses native `pg_dump` and `pg_restore --no-owner --role=pleey` into
a fresh cluster. The rehearsal preserved a Phase 03 account, ended party,
participant and 1,200-point result, then applied the Phase 04 restore command
without modifying the source database. See the
[recovery procedure](../../deployment/recovery.md) and
[PostgreSQL's bootstrap-role restriction](https://www.postgresql.org/docs/19/sql-alterrole.html).

Upgrade orchestration completes historical conversion and final schema migration
before current runtime initialization. Restoration revokes sessions, rotates the
installation epoch, invalidates old authority and cancels unfinished lifecycle
operations while preserving terminal history. Worker retirement retains history
and requires successful route removal before excluding the worker from active
reconciliation. Native migration, restore and generation-fencing regressions cover
these boundaries.

Completed rooms become eligible for execution retirement once their worker has
durable removal intent, including while its drain is deferred. Waiting for the
draining state creates a cycle on the final worker: its completed rooms demand
successor capacity before they can be released. The parties policy owns this
eligibility; persistence rechecks terminal state and authority under its existing
locks. Active parties still require safe transfer, and disposal never removes
party history. The focused policy regression failed before this correction.

Immutable worker/drain parent rows use `FOR NO KEY UPDATE`: this retains state
exclusion without deadlocking their children's foreign-key checks. A native
regression reproduced SQLSTATE `40P01` before the correction. Ownership fencing,
identity-first lock order and final lease checks after blocking reads remain
mandatory. Projection reads acquire the party lock before a separate joined
read, preventing a concurrent round transition from returning mismatched facts.
See [PostgreSQL row locks](https://www.postgresql.org/docs/19/explicit-locking.html#LOCKING-ROWS).

Admission, answers and reattachment readiness share the existing bounded command
lane. Each application policy receives locked facts and decides individual
outcomes; valid effects share a transaction. No authorization cache or parallel
handover-admission implementation was introduced. Round-completion hints invoke
the existing atomic policy and fall back to a fresh projection if stale.
Colyseus visibility uses native `StateView.has` before adding an existing object,
preserving small patches without changing privacy authorization.

A native reconnect retains its connection record while Pleey resets its visibility
grant for fresh authorization. Publication therefore checks the current native
view, even when no shared game state changed. The production browser journey
reproduced a missing post-reconnect snapshot before this correction and passed
afterward (28.5 seconds). It covered a durably accepted answer with a lost reply,
a failed lazy route, private-party reconnection and safe reload availability.

Retired rooms use the native shutdown code. Clients retain continuation proof and
skip the closed seat; ordinary network recovery still attempts native
reconnection. Placement uses Colyseus room listings, process counters and native
preparation reservations. Final capacity reservation runs in the destination's
existing command lane before source cutover; no database lock spans that RPC.

The native process failure matrix covered destination/source loss on either side
of cutover (four cases, 40.89 seconds). It preserved committed receipts, replaced
failed preparation and distinguished interrupted rounds from committed handover.
A separate two-build Temporal check covered pinned work, promotion and rollback
(5.01 seconds). Both builds used the candidate workflow/activity contract; future
workflow changes still require compatibility qualification.

The retained single-worker regression passed with 200 native players and ordinary
background work: 600 confirmations, p95 117.40 ms and p99 203.97 ms. Native
Prometheus rule tests cover expired observations, partial Pod coverage and
version-scoped demand. Metrics use `DescribeWorkerDeploymentVersion` statistics
and current SDK slots, not the deprecated enhanced task-queue API.

### Packaged deployment evidence

The frozen dependency tree excludes webpack's unused optional Sharp peer through
a scoped pnpm override; processing roles retain their explicit Sharp dependency.
All production-role native image checks passed on AMD64, including Temporal's
native bridge, OpenDAL and processing binaries. ARM64 and published-image scans
remain CI requirements. The actual development Compose setup passed frontend/API
readiness with two serving, routed realtime processes. Its shutdown rehearsal
exposed a missing relay dependency: realtime must stop before its start-delivery
worker. With that dependency, an empty installation drained and shut down normally.

The final packaged candidate passed all four Compose scenarios in 561.29 seconds:
promotion/rollback, interrupted CLI execution, native retirement, refused hooks,
cancellation, reduction/replacement, browser recovery and multi-store restore.
Both source workers initially hosted parties. After correcting shutdown ordering,
the existing drain/replacement case passed again in a 122.67-second focused run,
followed by normal Compose shutdown with its lifecycle hooks enabled.
Readiness follows initial version registration, avoiding a startup dependency
cycle. The native OS lock protects concurrent release commands.

The earlier Kubernetes candidate passed version promotion/rollback, cancellation, handover and abrupt
loss (three scenarios, 243.22 seconds). Required executable versions remained
until Temporal reported drainage. The test shortens only the optional delay after
drainage, not the native safety grace. Retained-data uninstall/reinstall preserved
database/controller UIDs, history, receipts, the journal and installation epoch.
Native poller history can outlive stopped Pods; removal allows seven minutes and
never clears finalizers. This installation-removal wait does not change gameplay
gates. The upstream [poller history default](https://github.com/temporalio/temporal/blob/main/common/dynamicconfig/constants.go)
is five minutes.

The HPA/Prometheus Adapter exercise retained three replicas after observations
expired, despite lowering the minimum to two. Restoring OTLP delivery permitted
reduction to two ready realtime and coordination replicas. The exercise used a
one-core realtime CPU request and shortened test stabilization windows; these are
not production sizing recommendations.

On `c73d30c4`, both native image architectures passed the complete Compose,
browser, filesystem and guide suites. Kubernetes passed its three distributed
scenarios (247.02 seconds) and retained-data removal/reinstall (303.07 seconds
for removal), but autoscaling setup still failed: a realtime surge Pod remained
Pending with `Insufficient cpu`, so complete fresh demand was unavailable.
The preceding upgrade rehearsal left its separate databases and storage running
in `pleey-upgrade`. The fixture now removes that namespace after all preservation
assertions and retains the chart's normal CPU requests, while keeping the same
600m scaling threshold. Failure artifacts include node reservations, all namespace
Pod inventory and HPA state. The corrected fixture still requires native
qualification; this evidence does not establish a production sizing limit.

The Compose disaster-restore case passed in 72.06 seconds. Pleey and both Temporal
databases were restored to a new PostgreSQL server; source databases remained
unchanged. A committed answer survived, recovered play paused, old guest access
was revoked, and an old-epoch workflow failed non-retryably without changing new
ownership. Restore preserves engine database/configuration identities and waits
for retained Schedule access before consumers start. Native membership convergence
was observed at approximately 40 seconds; this is separate from the healthy-engine
worker-crash gate.

A separate native Compose rehearsal passed with Temporal on its own PostgreSQL
server. Only that server held the two Temporal stores; the owner had no superuser,
database-creation, role-creation, replication or row-security-bypass privileges.
Native schema and namespace bootstrap succeeded. This qualifies dedicated-server
configuration and isolation, not a dedicated-server capacity comparison. The
capacity measurements below use the approved shared-server arrangement.

The deployed browser case passed in 65.45 seconds using Chromium, a 390 by 844
touch viewport, 200 ms latency and 200,000/32,000 bytes per second download/upload
limits. It hid the committed answer response and final handover notice during
actual worker replacement. Automatic reattachment reconciled the same durable
receipt and selected answer; visible sending feedback took 13.8 ms. This is
browser emulation, not real iPhone Safari or Android Chrome qualification.

The focused Kubernetes permissions/crash case passed in 73.06 seconds. Missing
exec access for one worker and missing fleet list/watch access preserved traffic
and ownership. Planned movement retained the answer; SIGKILL targeted the verified
Node process to prove abrupt loss. Recovery was paused and playable at 11.45
seconds, with authenticated host control at 11.63 seconds. Cleanup completed at
12.72 seconds and is measured separately.

### Workstation capacity evidence

On 2026-12-12 the owner selected this workstation for final capacity qualification
and approved separating it from GitHub's four-CPU CI runner. Automatic CI retains
correctness and the 200-player mixed-load case. Both large profiles remain
mandatory release gates with unchanged thresholds and candidate-linked evidence.
The following earlier measurement predates the native reconnect publication fix;
subsequent runs exposed latency misses and require renewed qualification.

The earlier native capacity candidate passed both profiles together in 168.55
seconds, without the profiler. The shared workstation was an i7-10750H with six
physical cores, twelve logical CPUs and 32.4 GB RAM. Six realtime processes used
ten PostgreSQL connections each; five separate client processes shared every
party through native TLS/Traefik. Both profiles included 100 host/observer
connections, three one-second answer bursts, saturated native import/media
consumers and guest cleanup. Lease duration was 10 seconds and the reattachment
window was 1.5 seconds. No unrelated build or test suite ran concurrently.

| Answer population                          | Confirmations | p95 (ms) | p99 (ms) | Maximum (ms) | Failures |
| ------------------------------------------ | ------------- | -------- | -------- | ------------ | -------- |
| 2,500 players                              | 7,500         | 200.02   | 223.36   | 238.84       | 0        |
| 2,650 players                              | 7,950         | 225.83   | 244.63   | 256.71       | 0        |
| 200-player party within the larger profile | 600           | 238.16   | 240.03   | 241.48       | 0        |

| Recovery p95                    | 2,500 players | 2,650 players | 200-player party          |
| ------------------------------- | ------------- | ------------- | ------------------------- |
| Network reattachment            | 543 ms        | 2,113 ms      | 2,113 ms                  |
| Planned controller reattachment | 2,663 ms      | 2,868 ms      | 2,886 ms                  |
| Planned shared gameplay pause   | 2,629 ms      | 2,206 ms      | Included in shared pause  |
| Crash controller recovery       | 12,923 ms     | 13,071 ms     | 10,065 ms                 |
| Crash host control while paused | 13,002 ms     | 12,918 ms     | Included in host controls |

Every measured recovery succeeded. The larger profile's maximum planned
controller reattachment was 2,925 ms and maximum crash controller recovery was
13,133 ms. These measurements establish the declared workstation run, not a
hardware-independent guarantee or a substitute for packaged/platform and
actual-device checks. The larger party and planned handover retain limited
headroom against their respective gates.

Profiling identified hot query-construction overhead as well as native socket
work. Identity-session, answer and publication adapters now use parameterized
Drizzle SQL templates for their repeated reads. They retain the same statements,
lock order, fresh session facts and final authority checks; timestamp and safe
integer decoding remain explicit adapter mappings. Existing native authorization,
admission, receipt and identity-race tests passed (11 cases across four files).
No authorization cache, SQL transaction bypass or relaxed deadline was introduced.

Pressure-policy and native lifecycle checks passed 26 tests in 5.63 seconds.
The separate native orchestration case passed in 43.18 seconds, including the
default 30-second stabilization window, automatic pg-boss/Temporal delivery,
Colyseus placement and source settlement. Both workers remained available after
the selective transfer. PostgreSQL coverage also proved that concurrent relief
requests accept one transfer/delivery and defer a competing drain; reconciliation
cancels an uncommitted selective transfer when its source has a requested drain.

An extended native room regression then demonstrated a fifth connection being
accepted on a worker configured for four. The synchronous connection check fixed
that failure; the handover case passed in 9.05 seconds with all four reserved
connections preserved. Colyseus's supported room lifecycle and its installed
`_onJoin` implementation were checked to confirm that `clients` already contains
the joining/reconnecting client before the application hook. The implementation
uses the public client collection, not private reservation fields.

### Workstation topology comparison (2026-12-13)

The current runtime was compared with six, four and five realtime processes on
the same workstation. Player counts, five client generators, background work,
ten database connections per realtime process, lease/reattachment settings and
all latency gates were unchanged. Six processes missed the 2,500-player answer
p95 gate at 261 ms. Four improved answer p95 to 177/183 ms for the two profiles,
but crash recovery exceeded 15 seconds. These results do not isolate hardware
as the only cause or establish that more replicas always improve latency.

Five realtime processes passed both complete profiles in 185.68 seconds without
profiling. Answer p95/p99 was 160/174 ms for 2,500 players and 189/206 ms for 2,650;
the 200-player party's p95/p99 was 204/206 ms. There were no failed answers or
recoveries. The highest measured recovery p95 values across the profiles were
2,267 ms for network reattachment, 1,870 ms for planned controller reattachment,
1,647 ms for planned pause, 14,333 ms for crash controller recovery and 14,284 ms
for crash host control. Crash recovery retains limited headroom.

That result did not reproduce on commit `a6022917`: the sampled 50-player party
reached 250.31 ms p95, and the 200-player party reached 289.79 ms. Aggregate
answers and all recovery timing gates passed, with no failed answers or
recoveries. It therefore remained unqualified. Optional per-transaction query
tracing then found delay across multiple database calls, rather than identifying
a single dominant query. One slow burst was split into two sequential batches.

A follow-up comparison kept five realtime processes and reduced each native
PostgreSQL pool from ten connections to six. Both complete profiles passed:
aggregate answer p95/p99 was 168/178 ms and 218/233 ms; the 200-player party was
233/235 ms. The highest recovery p95 values were 2,240 ms for network recovery,
2,510 ms for planned controller reattachment, 2,460 ms for planned pause and
13,742 ms for crash recovery. No answers or recoveries failed. This supports a
smaller concurrency budget on the shared workstation, not a universal pool size
or proof that database contention explains every latency variation.

The six-connection budget subsequently passed complete runs, but a repeat on
`76b21a9d` missed the 2,650-player gate: aggregate p95 was 275.83 ms and the
200-player party reached 315.43 ms. All answers and recoveries succeeded. The
commit's capacity status was marked failed; earlier passes did not override it.
Placement remained balanced, while first-burst persistence and scheduling took
longer. Four connections improved aggregate p95 to 232.66 ms but the large party
still missed at 278.14 ms.

Two connections passed a 2,650-player comparison (aggregate p95 148.25 ms,
large-party p95 117.15 ms) and then both complete profiles in 187.88 seconds.
The full run measured aggregate p95/p99 of 167.56/191.78 ms for 2,500 players and
240.14/280.37 ms for 2,650; the 200-player party measured 152.01/153.70 ms.
All 15,450 answers were confirmed and every recovery passed. The highest p95
across the profiles was 1,361 ms for network recovery, 2,509 ms for planned
controller reattachment, 2,489 ms for planned pause and 13,949 ms for crash
recovery. Aggregate answer latency retains limited headroom; these comparisons
support a smaller local pool, not a general production default or hardware-only
explanation.

Use five realtime processes with two PostgreSQL connections each for this
workstation's qualification fixture and record actual process counts in its
output. Production settings remain configurable. The comparisons changed only
fixture resource budgets and diagnostics; application behavior, safety rules and
thresholds stayed fixed. Final release evidence must still name the exact tested
commit and declared topology, without optional query tracing or CPU profiling.

### Ownership lease qualification (2026-12-13)

The clean `beefea7f` repeat confirmed every answer and passed network/planned
recovery, but crash-host recovery reached p95 15,018 ms in the 2,650-player
profile. The 15,000 ms gate failed; the earlier passing result did not override
it. A controlled comparison changed only the ownership lease from ten seconds
to eight, retaining five processes, two database connections per process,
background work and every acceptance threshold.

Both profiles passed in 181.42 seconds, with all 15,450 answers confirmed and
no failed recovery. Aggregate answer p95 was 173.97/199.82 ms; the large party
measured 145.87 ms. The highest crash-recovery p95 was 12,632 ms, leaving more
room for reconstruction and reattachment inside the fifteen-second budget.

Use an eight-second default for `REALTIME_LEASE_DURATION_MS`; this supersedes
the ten-second Phase 02 setting recorded in
[ADR 0032](0032-persist-game-commands-and-fence-runtime-ownership.md#phase-02-answer-burst-qualification-2026-12-03).
The setting remains configurable. Native Nest renewals occur every `ttl / 3`,
so this reduces tolerated stalls and increases renewal frequency by 25%.
PostgreSQL expiry, fencing, conservative local deadlines and the two-second
store-call timeout remain unchanged. Qualify changes against database round-trip
and process-stall behavior as well as crash recovery; the comparison does not
replace final commit/platform qualification.
See the [native lock guidance](https://docs.nestjs.com/reliability/locks).

### Ordinary worker experiments (2026-12-14)

The Phase 05 fixture used a single local Kind node (Kubernetes 1.37.3),
PostgreSQL 19, pg-boss 12.40.1, the native OTLP receiver and Prometheus
Adapter. Distributed parties were off. A maintenance pool initially ran with
one fixed replica. Twelve real sweep jobs were held alongside startup work.
With a target of four jobs per replica, bounds of one to three and a 30-second
downscale stabilization window, the first observed demand of 13 requested
three replicas at 34.4 seconds. All three were ready at 42.7 seconds.

Removing the test receiver endpoints left existing connections alive. After
restarting the test workers to break them, the HPA reported unavailable demand.
The three replicas remained while consumption resumed with export disabled for
over 35 seconds. Restoring export yielded a real zero and reductions to two and
one. Returning to fixed mode preserved the Deployment UID.

In a second run an 80-second exclusive lock on the disposable statistics table
blocked observation independently of game tables. The HPA held three replicas
on unavailable demand. Samples during the outage showed up to 13 of 100 client
connections and four lock waiters. It observed zero after release and reached
one ready replica about 52 seconds after the lock expired.

A separate test inserted a single empty maintenance snapshot dated 100 seconds
ahead of database time. The adapter withheld the pool metric and the HPA held
all three replicas. The workstation also experienced memory pressure and
monitoring restarts during this run. Its recovery time cannot isolate clock
skew. The controller returned to one ready replica when fresh data returned.

The [metric contract](../../deployment/kubernetes.md#ordinary-jobs) allows
three nominal monitoring intervals for the source and three export intervals
for collection. The [rule tests](../../../../scripts/test-utils/fixtures/autoscaling-rules.test.yaml)
exercise partial, future, stale, duplicate and idle inputs. Connection limits,
wait targets and stabilization require installation-specific load measurements.
These experiments establish the control behavior on this fixture only.

### Phase 06 merge qualification (2026-12-15)

**Capacity gate failed.** No run of [commit `5efa488a5`](https://github.com/cloud-native-aixmarseille/pleey/commit/5efa488a5eaf01cc62bd138c3cce34e00f13cc12)
passed both [load profiles and recovery limits](./0032-persist-game-commands-and-fence-runtime-ownership.md#capacity-and-responsiveness)
together. All 61,800 answers in the four completed runs were confirmed.
The fixture reported zero failed recovery operations or processing jobs
in those runs. Latency still exceeded the release limits. Results from different runs cannot be combined
to qualify a revision.

The clean Linux x86-64 worktree used Node 26.14.0 on a shared Core i7-10750H
with 12 logical CPUs and 30.2 GiB RAM. Five realtime processes with two database
connections each and five client processes shared local TLS through Traefik,
PostgreSQL, Temporal and Valkey. The fixture used the eight-second lease,
one consumer for imports, one for media and concurrent guest cleanup. Native
CPU profiles and query tracing were disabled.

```sh
workstation-manager-scratch -- env PLEEY_RUN_LOAD_TESTS=true \
  scripts/with-test-distributed.sh scripts/with-test-storage.sh \
  pnpm --config.verifyDepsBeforeRun=false --filter @pleey/e2e test:contracts \
  contracts/distributed-party-load.spec.ts
```

Each run used three synchronized bursts in 50 parties per profile, plus 100
host and observer connections. The sampled party had 50 or 200 players,
respectively. Answer columns give confirmation times in milliseconds. Recovery
columns give p95 in milliseconds. Planned and crash controller values show
the higher of the overall and sampled party p95.

| Run | Players | Overall p95/p99 | Party p95/p99 | Network | Planned | Pause | Crash | Host  |
| --- | ------- | --------------- | ------------- | ------- | ------- | ----- | ----- | ----- |
| 1   | 2500    | 255.4/308.6     | 334.9/335.2   | 527     | 1269    | 1232  | 12768 | 13149 |
| 1   | 2650    | 194.9/221.4     | 178.7/179.2   | 1535    | 2520    | 2489  | 14272 | 14333 |
| 2   | 2500    | 235.5/278       | 190.4/190.7   | 540     | 1456    | 1421  | 12359 | 12403 |
| 2   | 2650    | 261.6/306.1     | 171.3/171.8   | 3288    | 2572    | 1698  | 15397 | 15513 |
| 3   | 2500    | 197.3/234.5     | 190.9/192.3   | 514     | 1287    | 1251  | 16108 | 16026 |
| 3   | 2650    | 216.5/311       | 206.3/208.6   | 1749    | 1804    | 1632  | 14562 | 14497 |
| 5   | 2500    | 316.8/345.8     | 338.5/342     | 584     | 1470    | 1422  | 13840 | 13884 |
| 5   | 2650    | 227.4/271.7     | 272.3/273.2   | 1786    | 2585    | 2536  | 13656 | 13733 |

Run 4 stopped during setup in both profiles. Matchmaking rejected an
observer connection in the first profile. A load client failed in the
second. Other processes used over five logical CPUs in 62 of 121 two-second
samples. Run 5 began after the scans ended and still missed the answer
limits. During its first 2,500-player burst, measured answer persistence
reached 299 ms p95. The measurements do not establish a single cause.

CPU and event-loop columns give the highest per-process CPU time and highest
p99 event-loop delay in milliseconds. Database connections and fixture RSS
are the highest sampled values during the bursts.

| Run | Players | Realtime CPU/loop | Client CPU/loop | DB connections | RSS (MiB) | Imports/media/cleanup |
| --- | ------- | ----------------- | --------------- | -------------- | --------- | --------------------- |
| 1   | 2500    | 2314/35.9         | 2123.7/41.7     | 41             | 470.4     | 3/3/8                 |
| 1   | 2650    | 2232.2/55.5       | 2521.9/24.6     | 41             | 584.8     | 3/3/6                 |
| 2   | 2500    | 2454.4/30.5       | 1666.5/28       | 41             | 643       | 3/3/8                 |
| 2   | 2650    | 2634.9/35.8       | 1908/44.5       | 40             | 650.7     | 4/3/8                 |
| 3   | 2500    | 2299/24.7         | 2227.1/34.5     | 41             | 638.5     | 3/3/6                 |
| 3   | 2650    | 2603/48.9         | 1986.2/37.5     | 41             | 623.5     | 4/3/8                 |
| 5   | 2500    | 2483.3/29.1       | 2026.5/33.8     | 41             | 639       | 4/3/8                 |
| 5   | 2650    | 2357.7/32.6       | 2513.8/24.4     | 43             | 638       | 4/3/8                 |

A separate diagnostic used the same runtime and test sources with
`PLEEY_LOAD_TRACE_QUERIES=true`. The longest answer batch in each profile
took 194 ms. Traced database calls occupied 30 ms and 31 ms respectively.
The highest per-worker p95 wait for a database connection was 180 ms at
2,500 players and 205 ms at 2,650. These waits cover all operations. The
trace cannot attribute the remaining time in either batch to pool waits.
The 2,650-player crash host recovery p95 reached 15,161 ms against a
15,000 ms limit. The diagnostic is excluded from release qualification.

Keep the [workstation gate](../../deployment/qualification.md) closed until
a complete run passes for the exact release revision.

### Locating contention during qualification (2026-12-15)

Measure connection acquisition inside each traced answer batch separately
from its PostgreSQL calls. For abrupt loss record when recovery was requested,
when the successor activated and when hosts and controllers could use it.
Keep the existing load, background work, lease, retry rules and latency limits.
Trace runs guide diagnosis. The release gate still requires an uninstrumented
run on the exact candidate.

The trace for 12 parties on a failed worker recorded 306 attempts to insert
ownership rows across the survivors. Reconnecting clients and reconciliation
can observe the same pending recovery. A read of the open transfer and its
current ownership generation may return that existing operation without
locking the fleet. Only the parties policy can decide reuse. Missing,
superseded or otherwise ineligible records still take the original locked
path, recheck current facts and publish any new work atomically.

The same workstation and workload as the Phase 06 measurement ran with
`PLEEY_LOAD_TRACE_QUERIES=true`. The baseline used the runtime from
`d68759c4e`. The revised run combined the [answer reads](./0032-persist-game-commands-and-fence-runtime-ownership.md#reducing-answer-and-publication-contention-2026-12-15)
and reused pending recoveries. Each committed batch used seven calls
including begin and commit, down from nine. Times are p95 in milliseconds.
Insert attempts count ownership statements on surviving realtime workers,
including conflicts, across all parties affected by the crash.

| Runtime  | Players | Pool wait | Answer | Affected parties | Insert attempts | Host recovery |
| -------- | ------- | --------- | ------ | ---------------- | --------------- | ------------- |
| Baseline | 2,500   | 103       | 169    | 13               | 209             | 13,630        |
| Revised  | 2,500   | 106       | 190    | 12               | 34              | 12,016        |
| Baseline | 2,650   | 133       | 202    | 12               | 306             | 13,644        |
| Revised  | 2,650   | 111       | 179    | 11               | 31              | 12,783        |

Both runs confirmed every answer. The smaller profile had a slower overall
answer p95 in the revised run. These samples demonstrate fewer database
calls. They do not establish a uniform latency improvement.

### Connection budget after reducing transaction calls (2026-12-15)

The first uninstrumented run of `f295d76aa` confirmed all 15,450 answers.
Both sampled parties exceeded 250 ms p95 at 265 and 282 ms. In one burst
the first party to receive an answer reached the pool last among eleven
parties. In another the 200-player party split into 160 and 40 answers.
Starting connection acquisition after 20 ms while continuing to collect
inputs produced more split batches in the smaller profile and a 352 ms
aggregate p95. Keep the existing collection behavior.

Use three connections per realtime process for this workstation, replacing
the [earlier two-connection setting](#workstation-topology-comparison-2026-12-13).
Five workers can now use five additional connections in total. The traced
comparison used the same five client processes, answer bursts, background
pressure, eight-second lease and latency limits. Pool wait p95 was 102 and
113 ms. Aggregate answer p95 was 183 and 196 ms, and sampled party p95 was
144 and 156 ms. Crash host recovery stayed below 12.8 seconds. PostgreSQL
peaked at 45 of 100 connections in each profile. This is a local resource
budget. Production pool sizes remain configurable.

In the separate 200-player test, [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/49551403303)
retained all scores but observed no completed media job by the last burst.
Verify runnable import and media queues around each burst and require
progress before the last round. Include all 600 answers in the latency
distribution. Work finished after the game cannot satisfy this check.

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
