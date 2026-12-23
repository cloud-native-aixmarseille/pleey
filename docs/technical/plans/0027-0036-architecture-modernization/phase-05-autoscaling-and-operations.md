# Phase 05: Ordinary-worker autoscaling and operational qualification

- P05-M/P/O received owner approval on 2026-12-01. Implementation merged in [PR #645](https://github.com/cloud-native-aixmarseille/pleey/pull/645) on 2026-12-14. Each release revision still requires its own [capacity qualification](../../deployment/qualification.md).
- Approved scope: [ADR 0040](../../architecture/adr/0040-sequence-complete-modernization-cutovers.md).
- Prerequisite: [Phase 04](phase-04-distributed-parties-and-handover.md) merged and deployable.
- Implementation PR: [#645, `feat(operations): scale ordinary workers from measured demand`](https://github.com/cloud-native-aixmarseille/pleey/pull/645).
- Next release: [Phase 06](phase-06-optional-installation.md).

Read the [shared execution contract](index.md#implementation-review-and-execution). Earlier releases already include their production checks, backups, diagnostics and required lifecycle behavior. This PR adds optional load-based scaling for ordinary PostgreSQL job consumers and extends sustained operating evidence. It must not be a deferred correctness or cleanup phase.

## Owner validation

The [official Nest module audit](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#official-nest-module-audit) retains existing Terminus health checks, native library shutdown and vendor-neutral OpenTelemetry. Do not add Nest Observe, a second scheduler or a queue engine to implement autoscaling. No audited Nest module replaces trustworthy pg-boss demand observations, Kubernetes controllers or the approved failure behavior. P04-W reaffirmed Temporal on 2026-12-01; this phase uses Phase 04's selected engine and version-lifecycle procedures.

Inherited choices: [ADR 0035](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md) selects Kubernetes Deployment/HPA/Prometheus Adapter, native pg-boss statistics/shutdown, at least one consumer per enabled ordinary pool and fixed Compose counts. [ADR 0034](../../architecture/adr/0034-release-complete-self-hosted-production-versions.md) supplies the release/recovery contract. No KEDA, new queue engine, full observability stack or Compose autoscaler is proposed.

| ID    | Selection to validate     | Recommendation and consequence                                                                                                                                                               | Status               |
| ----- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| P05-M | Demand observations       | Native persisted pg-boss snapshots with bounded retention, mapped through the existing telemetry path; complete, fresh, deduplicated observations per configured pool                        | Validated 2026-12-01 |
| P05-P | Worker pool configuration | Named `backend.roles.worker.pools` entries reuse the fixed-pool boundary from Phase 03; one worker artifact with per-pool bindings, replica mode and concurrency/resource/connection budgets | Validated 2026-12-01 |
| P05-O | Operations deliverables   | Versioned runbooks and reproducible load/restore scenarios within existing docs/test tooling; optional OTLP export and existing metrics integrations, without a new operations application   | Validated 2026-12-01 |

Exact metric names, thresholds, scrape/observation windows, scaling policies and sustained-test durations are implementation parameters selected from measurements. Publish the evidence and safe operating envelope; do not describe an arbitrary default as established capacity.

P05-M's [source review and alternatives](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#ordinary-worker-metric-source-review), owner validated on 2026-12-01, select a narrow infrastructure adapter over native statistics. This adds periodic database statistics writes and bounded history only for enabled ordinary-worker autoscaling. It does not add a business entity, custom SQL counter or another monitoring service; the already selected metrics facilities remain optional for fixed-count installations.

## Starting points

Extend Phase 02's native job handlers/shutdown, Phase 03's processing pools, Phase 04's HPA/Prometheus Adapter integration and the [B11-selected telemetry package](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md#b11-telemetry-ownership-and-lifecycle-validated-2026-12-02) at `application/backend/src/platform/telemetry/`. Reuse [Helm values/schema](../../../../charts/application/values.yaml), existing CI/deployment test harnesses and the complete release/recovery procedures. Do not create another platform lifecycle interface.

## Ordered implementation

### 1. Specify and implement honest demand metrics

Inventory native pg-boss observations available in the selected version. Derive ready backlog and active work per configured pool without counting future jobs, historical totals or terminal failures. Include wait age/saturation where useful for qualification. Keep recorded statistics bounded and avoid scanning full job tables for every scrape.

Configure native `persistQueueStats` consistently on the monitoring/read instances used by autoscaling, with explicit bounded `queueStatRetentionDays`. Read only the latest raw snapshot per configured queue through `getQueueStats`, with a bounded query and no forced recount/downsampling. Reuse native monitoring, snapshot retention and OpenTelemetry instrumentation; keep the additional source-age/pool mapping in infrastructure and wire it through the existing composition layer.

Distinguish source-observation freshness from exporter/scrape freshness. Several workers observing the same database queue must not multiply demand. Define and test aggregation for missing/partial observations, empty real demand and stale recorded statistics. Unknown metrics never become zero merely through a fallback expression.

Keep counts and source capture time from the same observation. Deduplicate within installation/database/queue before pool aggregation, require every configured queue and use the oldest constituent time to assess pool freshness. Treat missing, stale or implausibly future observations as unavailable through the actual Adapter/HPA path, preventing reduction on incomplete demand while allowing growth justified by other valid signals. Do not turn a partial sum into a complete pool total.

Keep domain/application code independent of Prometheus and Kubernetes. Expose bounded infrastructure observations through the existing telemetry path. Document names, units, labels, freshness and interpretation so Prometheus Adapter rules and operator diagnostics use the same contract.

### 2. Add optional ordinary-worker scaling

Add schema-validated Helm configuration per worker pool. Use ordinary Deployments and HPA/Prometheus Adapter, retaining fixed-count mode without those optional metrics resources. Enabling this autoscaling requires PostgreSQL and separate worker processes; reject incompatible colocated role selections.

Apply [P05-P's pool configuration boundary](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#ordinary-worker-pool-configuration-review), validated on 2026-12-01: extend `backend.roles.worker.pools` with optional autoscaling while preserving the names, bindings and fixed execution settings introduced with Phase 03. Each PostgreSQL pool has one Deployment using the same worker artifact; replicas run the same registered handlers. Validate known capability-compatible queues, one pool definition per queue, complete enabled-queue coverage and one replica-count mode. Keep pool settings in startup composition and native queue adapters, outside business handlers.

Require at least one consumer for every enabled pool. Set maximum replicas and per-process concurrency from tested CPU/memory, storage, downstream delivery and total database connection budgets. Preserve reserved short delivery capacity so media jobs cannot starve lifecycle starts or identity maintenance. Do not transfer running functions, wait for the full queue to empty or add Temporal/OpenKruise to ordinary workers.

Include simultaneous pool maxima and temporary rollout overlap in the connection/resource budget, alongside HTTP, realtime, coordination and shared database-service demand. Do not infer sufficient database capacity from each pool being valid in isolation. Keep Compose fixed counts and colocated consumers on the same queue/handler configuration boundary; autoscaling does not introduce another provider or runtime package.

HPA owns replicas only when enabled. Preserve stable resources when switching between fixed and HPA modes; Helm/GitOps must not race the selected count owner. Reuse compatible cluster metrics facilities and provide exact installation requirements without deleting shared resources on uninstall. Compose remains fixed-count with the existing automatic lifecycle behavior.

### 3. Prove shutdown and sustained operating limits

Exercise native pg-boss stop-claiming, bounded settlement, retry/expiry and uncertain external-effect reconciliation under repeated scale changes. Terminate media subprocesses and reject obsolete publication. A job handler timeout cannot authorize a second unguarded publication while the first effect may still complete.

Measure burst arrival, prolonged backlog, mixed media/import/identity/relay work, storage throttling and database slowdown. Test growth, stabilization and reduction while preserving the approved game load/latency gates. Report queue age, throughput, memory/event-loop behavior and database headroom alongside replica counts. Scaling does not make an oversized single party divisible or remove storage bottlenecks.

Use bounded experiments on isolated installations. Determine sustainable load and recovery time empirically; do not broaden the published support claim beyond the measured configuration. If required responsiveness fails, fix the responsible implementation or configuration before merge rather than weakening the existing gate.

### 4. Complete operational evidence and guides

Apply [P05-O's operational release package](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#operational-release-package-review), validated on 2026-12-01: extend the existing [operations guide](../../development/backend/operations.md) and predecessor qualification harnesses. Keep procedures and scenarios versioned with the release; use existing engine/platform commands, health/logs and optional OpenTelemetry export without adding an operations application or mandatory monitoring/backup service.

Provide concrete diagnosis for rising ready backlog, active work stuck past budget, stale metrics, failed delivery, exhausted processing retries, unsafe drain deferral and unavailable dependencies. Link each symptom to existing logs/metrics and a bounded supported action. Preserve useful operation with external diagnostic export disabled.

Document prerequisites, expected outcome and failure handling for each supported action. Rehearse representative procedures on isolated installations and retain release identity, configuration, workload and measured limits with the existing CI/release evidence. Do not prescribe more workers for database/storage saturation or create tests that merely repeat runbook text.

Rehearse backup/restore under backlog and interrupted coordination using earlier procedures. Verify matching release/schema identity, required private files, pg-boss state, Temporal state where enabled and invalidation of restored authority. Record recovery limitations and installation-owned retention/schedule settings without requiring another backup service.

Update Helm schema/examples, resource-sizing guidance, deployment commands and generated documentation. Include fixed-only, ordinary-autoscaled and distributed configurations as examples of capability/settings combinations, never named application profiles or separate code paths. Remove temporary metrics probes and duplicate exporter/statistics loops before merging.

## Acceptance and failure coverage

| ID      | Required proof                                                                                                                                       | Layer                                 |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| P05-T01 | Native ready/active observations distinguish future, failed and retained jobs; repeated exporters cannot multiply demand                             | Real pg-boss plus aggregation tests   |
| P05-T02 | Missing/stale/partial/future source observations and collection outages cannot authorize reduction; valid independent signals may still allow growth | Exporter/adapter/HPA integration      |
| P05-T03 | Fixed/HPA transitions preserve one count owner; min/max/concurrency and provider restrictions are enforced                                           | Schema plus actual Kubernetes         |
| P05-T04 | Growth/reduction with active jobs preserves durable acceptance, bounded shutdown and exactly guarded publication                                     | Real consumers/database/subprocesses  |
| P05-T05 | Mixed backlog and database/storage contention preserve reserved delivery capacity and approved game responsiveness                                   | Sustained mixed load                  |
| P05-T06 | Optional diagnostics/metrics services do not become requirements for fixed or embedded installations                                                 | Actual configuration/deployment smoke |
| P05-T07 | Restore with queued/active jobs and coordination operations follows earlier recovery rules without resurrecting obsolete authority                   | Isolated native restore               |
| P05-T08 | Runbooks reproduce symptoms/actions; image/release/configuration changes pass existing full smoke and generated docs checks                          | Operational rehearsal plus CI         |

Run relevant existing unit/integration suites, root lint/build/documentation checks and actual HPA/failure/load exercises. Reuse Phase 04's qualification harness; extend only for new ordinary-job failure modes and sustained behavior. Report executed durations and resource costs, not just configured scenarios.

## Merge and handoff

- [x] Owner validated P05-M/P/O. [ADR 0035](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#ordinary-worker-experiments-2026-12-14) records measured settings and limitations.
- [x] [Ordinary autoscaling](../../deployment/kubernetes.md#ordinary-jobs) is optional and independent of distributed parties.
- [x] [PR #645](https://github.com/cloud-native-aixmarseille/pleey/pull/645) records workstation results for the tested PR revision and its final [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/49304826600) passed.
- [ ] The release artifacts include passing P05 evidence for their exact source revision.
- [x] Fixed and distributed behavior remains supported. Persistent embedded production remains deferred under ADR 0043.
- [x] Phase 06 reused the online runtime and deployment checks for optional installation.

Integration reference: [Kubernetes Horizontal Pod Autoscaling](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/). Pleey-specific demand aggregation and stabilization remain subject to the actual gates above.
