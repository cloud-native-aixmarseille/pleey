# Kubernetes installation

Use the supported Kubernetes and Helm versions pinned in
[`mise.toml`](../../../mise.toml). The `pleey` umbrella chart owns application
workloads and can provision PostgreSQL, Valkey, SeaweedFS and Temporal.
PostgreSQL is required and can also be supplied externally. Use a dedicated
namespace for each installation. Manage shared controllers, CRDs, the Gateway
and certificate separately. Reuse compatible cluster prerequisites across
Pleey installations.

## Shared prerequisites

Use the exact upstream versions in
[`create-kubernetes-cluster.sh`](../../../scripts/test-utils/create-kubernetes-cluster.sh)
as the qualification reference for Gateway API, Traefik and CloudNativePG.
Its Kind and Cilium setup belongs to tests; retain your cluster's supported CNI.
An enforcing NetworkPolicy implementation is required for the chart's isolation
guarantees. Cluster-scoped prerequisites require cluster administrator access.

Distributed installations also need fleet-control access to the Kubernetes API.
Set `networkPolicy.fleetApiEgress` for the actual API endpoint and verify access
using the fleet service account. CNI-specific policy can be necessary: Cilium's
default `ipBlock` selectors do not match control-plane nodes. On those clusters,
provision a separate `CiliumNetworkPolicy` selecting only
`app.kubernetes.io/instance=<release>` and
`app.kubernetes.io/name=backend-fleet-control`, with egress to the
`kube-apiserver` entity on the API port. Keep that cluster-specific policy outside
the portable application chart. Do not grant API egress or service-account
tokens to realtime workers. See
[Cilium's API-server policy guidance](https://docs.cilium.io/en/stable/security/policy/layer3/).

Enable Traefik's Kubernetes Gateway provider, disable its Ingress provider when
it is unused, and provide a GatewayClass and HTTPS Gateway with your existing
TLS Secret. Permit HTTPRoutes from the application's namespace. Configure
`routing.parentRef`, `routing.hostname` and `backend.config.environment.FRONTEND_URL`
for that same HTTPS origin. The application chart owns the HTTPRoute for
GraphQL/native auth, `/realtime` and optional signed media. The controller must
support the extended `HTTPRoutePathRewrite` feature from Gateway API: `/realtime` is
stripped before the request reaches Colyseus. If the Gateway
controller's namespace or pod labels differ from the defaults, update both
`networkPolicy.gatewayPeers` and the controller peer in
`seaweedfs.networkPolicy.extraIngress`. Keep backend access to S3 enabled.

## Values and secrets

Use the chart archive and `helm-images.json` from the same release or
[remote test build](./qualification.md#remote-test-installation). Supply
installation settings in one values file.

- `backend.config`: shared typed runtime settings, Secret references, optional
  CA bundle and `secretRevision`.
- `backend.roles`: HTTP, realtime, ordinary worker, coordination, fleet-control,
  bundle, upgrade and admin image settings. HTTP and ordinary workers may use
  multiple replicas. Realtime has one replica when distributed parties are
  disabled. Enable `bundle` and disable HTTP/realtime/worker to colocate those
  roles in one process; this arrangement does not support distributed parties.
  Both arrangements use PostgreSQL. Separate HTTP or realtime workloads require
  an enabled worker for maintenance and every enabled queue. For an upgrade-only
  release, disable all three serving roles together.
- `frontend-web`: immutable browser delivery, its image and workload settings.
- `postgresql`, `valkey`, `seaweedfs`, `temporal`: native upstream chart settings.
- `routing` and `networkPolicy`: public exposure and explicitly allowed peers.

Read the maintained [root values](../../../charts/application/values.yaml),
[backend values](../../../charts/application/charts/backend/values.yaml) and
[frontend values](../../../charts/application/charts/frontend-web/values.yaml).
Schemas reject unknown Pleey settings. CloudNativePG limits Cluster names to 50
characters; use `postgresql.fullnameOverride` for long release names and update
the database URI and egress selectors accordingly. Disabling an upstream service requires
an existing provider, its credentials and explicit egress rules. It does not
disable the corresponding product behavior.

Before installation, provision the Secrets named by those values. Defaults use:

| Secret                         | Required keys                                                    |
| ------------------------------ | ---------------------------------------------------------------- |
| `pleey-postgresql-bootstrap`   | `username=pleey`, `password`, type `kubernetes.io/basic-auth`    |
| `pleey-runtime`                | `DATABASE_URL`, `BETTER_AUTH_SECRET`                             |
| `pleey-valkey` (when enabled)  | `password`, matching the default user's password in `VALKEY_URL` |
| `pleey-storage` (when enabled) | `seaweedfs_s3_config`, native SeaweedFS identities JSON          |

The minimal chart disables email, media, imports, CAPTCHA and
[distributed parties](#distributed-parties). Enable each through
`backend.config.environment.PLEEY_CAPABILITY_<NAME>` and configure its provider.
CAPTCHA needs `CAP_SECRET` and `VALKEY_URL`. Media and imports each need a
storage provider. S3 requires its two credential references. Filesystem
storage requires a persistent volume accessible to HTTP and workers.
Enable an upstream chart only when using its bundled service. An external
provider uses the same application settings.

Add paired SMTP credential references under `backend.config.secrets` when your
provider requires authentication. Configure its host, port, sender and TLS mode
under `backend.config.environment`. The current chart expects an existing SMTP
service; it does not manage mail-provider accounts or DNS.

For bundled PostgreSQL, use the matching application password and
`pleey-postgresql-rw:5432/pleey` in `DATABASE_URL`. Use TLS verification and set
`backend.config.caBundleSecret` to `{name: pleey-postgresql-ca, key: ca.crt}`.
CloudNativePG supplies that CA after provisioning the database. For external
providers, reference a bundle containing their trusted CA certificates, including
private SMTP certificates where relevant. Do not disable certificate validation.

Bundled SeaweedFS uses persistent data volumes and a normal release-owned
`storage-initialize` Job to create the private bucket idempotently. Its native
shell talks only to internal master/filer services. The job has no Kubernetes
API token and does not embed credentials. Keep anonymous reads disabled.
Keep the bundled S3 Service in the release namespace so the initialization
Job and media route can reach it. Set `routing.media.serviceName` to the
chart's S3 Service name. The host of
`backend.config.environment.FILE_STORAGE_S3_ENDPOINT` must match that Service,
using the short name or the actual namespace with an optional `.svc` or
`.svc.cluster.local` suffix. For example, the `pleey` release in the `games`
namespace can use `http://pleey-seaweedfs-s3.games.svc:8333`.
Disable `seaweedfs.enabled` for external S3. External buckets must exist before
accepting uploads.

For filesystem storage, set `backend.config.environment.FILE_STORAGE_PROVIDER`
to `filesystem`, configure `FILE_STORAGE_FILESYSTEM_ROOT`, and set
`backend.config.fileStorageVolume.existingClaim` plus its matching `mountPath`.
Use an externally provisioned persistent claim with access modes matching all
readers/writers. Keep `seaweedfs.enabled=false` and `routing.media.enabled=false`.
Independent pods on multiple nodes require shared durable storage.

Configure ordinary workers under `backend.roles.worker.pools`. Each pool has
`queues`, fixed `replicas` (default one) or `autoscaling`, optional per-binding `concurrency`,
resources and a database connection budget. Assign each enabled binding once.
Keep `maintenance` and `email` separate from `imports` and `media`, as in the
[fixed example](../../../charts/application/ci/capabilities-values.yaml).
Distributed installations also reserve a pool exclusively for `coordination`
start delivery. All pools use one image with a Deployment per pool.

See [storage and processing](../development/backend/storage-and-processing.md)
for provider settings, connection budgeting and retention.

## Distributed parties

Distributed parties require Valkey, Temporal, OpenKruise and the Temporal Worker
Controller. Keep the two controllers and their CRDs outside the Pleey release.
Use the maintained versions in
[`install-distributed-controllers.sh`](../../../scripts/test-utils/install-distributed-controllers.sh)
as the qualification reference. Reuse an existing compatible controller and its
certificate provisioning. The script's self-signed webhook certificate and
single-namespace watch are disposable test settings; configure certificate
rotation and the watched namespaces for the actual cluster.

Set `backend.config.environment.PLEEY_CAPABILITY_DISTRIBUTED_PARTIES` to `"true"`,
enable `backend.roles.coordination` and `backend.roles.fleet-control`, and supply
`TEMPORAL_ADDRESS` and `TEMPORAL_NAMESPACE`. Add Secret references for
`VALKEY_URL` and `FLEET_CONTROL_TOKEN` under `backend.config.secrets`. External
Temporal can use `TEMPORAL_TLS="true"` and a `TEMPORAL_API_KEY` Secret reference.
Keep its namespace provisioned and its network destination explicitly allowed.
The [distributed values example](../../../charts/application/ci/distributed-values.yaml)
shows the component scopes; replace its synthetic API address and provider
settings with installation values.

Reserve a separate ordinary-worker pool with `queues: [coordination]`. This pool
delivers short durable start requests to Temporal; media and import consumers
must not consume its concurrency budget. Coordination processes run workflows,
and realtime processes consume preparation activities. Count their PostgreSQL
connections, native Temporal persistence connections and surge replicas in the
database budget.

For bundled Temporal, enable `temporal.enabled` and provision the restricted
database role, both databases and its password Secret before schema setup. The
[bundled values example](../../../charts/application/ci/distributed-bundled-values.yaml)
uses separate `temporal` and `temporal_visibility` databases on Pleey's PostgreSQL
server. The role has no superuser, database-creation or role-creation privileges.
The native Temporal schema and namespace Jobs run before its consumers become
usable. Sharing a server also shares contention and outages. A dedicated
PostgreSQL server uses the same Temporal datastore settings with its own address,
credentials, trusted CA and network egress; keep both native databases backed up.

Realtime uses an OpenKruise CloneSet. A normal count reduction or replacement
first closes new placement, prepares destinations and transfers party authority.
The source remains reachable until safe removal is confirmed. Insufficient final
fleet capacity defers removal. Direct Pod deletion, eviction and node loss can
bypass planned handover; they use crash recovery and host-controlled continuation.
Adding replicas does not divide a large party across processes.
The shared [capacity policy](../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#decision)
permits bounded selective handovers for sustained occupancy pressure when another
worker has headroom. It leaves healthy parties in place and does not change the
desired count owned by HPA or configuration.

Keep `backend.config.fleetGateway` aligned with the actual Gateway's name,
namespace and listener. Fleet control publishes exact-worker Services and
HTTPRoutes and verifies reachability before activation. It runs one replica and
receives the scoped Kubernetes API permissions. Its replacement temporarily
pauses fleet reconciliation; existing worker routes and sockets remain in place.
Realtime workers receive no Kubernetes credentials.

The Temporal Worker Controller owns coordination deployments and promotes each
new immutable version. Old versions remain available for their pinned unfinished
workflows, then follow the chart's sunset delay. Do not delete their Deployments
or change their image in place. Rollbacks require compatible database, workflow
and realtime activity contracts; retaining a workflow image does not make an
incompatible activity consumer safe. Preserve the release manifest and allow
capacity for overlapping versions.

## Optional worker autoscaling

### Ordinary jobs

Separate PostgreSQL consumers can scale independently of distributed parties.
Compose and the bundled process keep configured counts. Fixed pools need no
monitoring service. To enable one HPA, first set up the [metrics path](#metrics-path).
Merge the [worker example](../../../charts/application/ci/worker-autoscaling-values.yaml)
into your installation values, preserving existing network egress rules. Omit
`replicas` on each autoscaled pool. Render the merged values, review the connection budget and
apply with the usual Helm upgrade procedure.

The HPA targets the pool's existing Deployment. Exclude its replica field
from GitOps reconciliation. Keep at least one consumer and set explicit
`minReplicas`, `maxReplicas`, `targetJobsPerReplica` and
`scaleDownStabilizationSeconds`. Choose the target from measured processing
times, concurrency and acceptable wait. The example uses four jobs per Pod
and 120 seconds of stabilization. Growth is bounded at two Pods per 30 seconds,
reduction at one per 30 seconds. Optional `targetCPUUtilizationPercentage`
requires CPU requests and metrics-server. To return to fixed counts, omit
`autoscaling` from the complete values (or clear an inherited object with
`null`), set `replicas` and verify the HPA disappears and the Deployment
reaches its desired count before retiring any dedicated metrics resources.

Set `backend.config.databaseConnectionBudget.maxConnections` within the actual
PostgreSQL limit. The chart adds all enabled serving roles and pools at
their simultaneous maxima, one surge Pod per rolling workload, and at least
two concurrent coordination versions. Raise `coordinationVersions` for more
retained versions. Set `reservedConnections` for PostgreSQL reserved slots,
maintenance, upgrades, terminating connections, other clients and any shared
Temporal stores including rollouts. Count both persistence and visibility
pools for every Temporal server process. The chart cannot discover external
clients. Verify actual usage and CPU, memory, storage and delivery headroom
before increasing a limit.

Enabling any ordinary HPA turns on native pg-boss monitoring across all
supervisors, including fixed pools and realtime. Supervision runs every five
seconds, monitoring targets ten seconds and native retention is one day with
partition cleanup. Only the selected pools export demand. Every five seconds
each reads the latest snapshot per bound native queue. Missing or invalid
data, a failed read or a batch taking over two seconds withholds the batch.

The raw gauges share `namespace`, `pod`, `worker_pool` and `worker_bindings`.
`pleey_worker_expected_queues` counts native queues. The other gauges also
carry `queue`. Use `pleey_worker_ready_jobs` and `pleey_worker_active_jobs`
for counts, `pleey_worker_oldest_ready_seconds` for wait age when present and
`pleey_worker_captured_at_seconds` for database observation time in Unix seconds.
The rules match each batch, take the newest snapshot per queue across replicas
and require every queue before summing ready and active jobs. Future work,
retained completions and terminal failures contribute nothing. A real empty
pool reports zero. The external metric `pleey_worker_demand` is unavailable
when a required observation is 30 seconds old or more, over one second ahead,
or collection or rule evaluation is 15 seconds old. Keep clocks synchronized.
Missing demand blocks reduction. A valid CPU signal can still request growth.
See [worker diagnosis](../development/backend/operations.md#ordinary-worker-diagnosis).

### Distributed workers

Enable `backend.roles.realtime.autoscaling.enabled` and/or
`backend.roles.coordination.autoscaling.enabled` only with a working metrics
path. Fixed counts require no metrics service. HPA owns enabled replica counts;
leave their workload `replicas` fields out of GitOps patches. The native Temporal
Worker Controller creates a separate HPA for each managed coordination version.

### Metrics path

Use the cluster's metrics-server for CPU, Prometheus Adapter for custom/external
metrics, and a compatible OTLP HTTP metrics endpoint. Set
`backend.config.environment.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` to the complete
metrics URL and allow its actual destination Pod port through
`networkPolicy.externalEgress`. Diagnostic trace/log export remains independent.
For example, Prometheus's native OTLP receiver uses
`http://prometheus-server.monitoring.svc/api/v1/otlp/v1/metrics`; its Service port
80 maps to Pod port 9090. Keep this receiver private to trusted senders.

Merge [Pleey's recording rules](../../../charts/prerequisites/pleey-demand.rules.yaml)
and [adapter rules](../../../charts/prerequisites/prometheus-adapter-values.yaml)
into existing services. For distributed scaling, configure kube-state-metrics
to expose Pod phases and the labels `app.kubernetes.io/name`, `temporal.io/build-id` and
`temporal.io/deployment-name`. Use one Pleey installation per namespace. Keep
metric labels and source timestamps through the OTLP pipeline; a fresh scrape
cannot make an old observation current.

The [upstream Prometheus values](../../../charts/prerequisites/prometheus-values.yaml)
provide a small optional starting configuration. They enable its native OTLP
receiver and Kubernetes inventory collection, with no Alertmanager or dashboard.
Install shared services separately from the Pleey release; merge existing jobs,
resource budgets, storage, access controls and TLS settings rather than replacing
an organization's monitoring configuration. Do not register a second adapter for
the same Kubernetes metrics API.

```sh
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm upgrade --install prometheus prometheus-community/prometheus --version 31.2.0 \
  --namespace monitoring --create-namespace \
  -f charts/prerequisites/prometheus-values.yaml -f monitoring-values.yaml \
  --set-file 'ruleFiles.pleey-demand\.rules\.yaml=charts/prerequisites/pleey-demand.rules.yaml'
helm upgrade --install prometheus-adapter prometheus-community/prometheus-adapter --version 5.4.3 \
  --namespace monitoring -f monitoring-adapter-values.yaml \
  -f charts/prerequisites/prometheus-adapter-values.yaml
```

The adapter's values must identify that Prometheus server and the cluster's
trusted API-serving certificate configuration. Reuse an existing metrics-server
with trusted kubelet certificates. The disposable Kind test configuration is not
a production certificate setup.

### Distributed demand

Realtime demand measures room and connection occupancy, including prepared-room
reservations. Coordination demand combines native version-scoped backlog and
occupied SDK slots, deduplicating the shared backlog across consumers. Export
runs every five seconds; the rules withhold observations older than 15 seconds,
implausibly future timestamps and incomplete live-worker coverage. Missing
signals prevent reduction; other valid signals may still justify growth.
`ScalingActive=True` alone does not establish that all signals are available:
HPA may still have a valid CPU observation while custom demand is missing.
Inspect its current metrics and the adapter's source freshness when diagnosing
a retained replica count. CPU utilization targets use the Pod's CPU request as
their denominator; an undersized reservation can request growth even at idle.
Tune targets, resource limits and stabilization against the installation's load.
Autoscaling does not split a single large party across processes.

## Installation and changes

```sh
helm install pleey CHART_ARCHIVE --namespace pleey --create-namespace \
  -f installation-values.yaml -f helm-images.json \
  --wait --wait-for-jobs --timeout 20m
helm test pleey --namespace pleey \
  --filter name=pleey-test-backend,name=pleey-test-frontend
```

The installation budget includes bundled Temporal schema and namespace creation
and the native worker controller's bounded exponential retry backoff. A healthy
Temporal service can precede worker readiness while that retry is pending. Inspect
the namespace Job and `WorkerDeployment` conditions before diagnosing a stalled
install; do not restart the controller or clear safety gates to force readiness.
Installations without distributed parties usually need less startup time.

The release-owned `upgrade` Job uses explicit Secret references and waits for
the database before running schema and data conversions. Configure durable
storage when retained media needs conversion, even if media delivery is disabled.
All serving roles wait for a compatible committed schema and data-ready marker. These are
normal resources, without install/upgrade hook ordering. GitOps reconciliation
must preserve that readiness behavior and report failed Jobs.

ConfigMap changes roll the HTTP workload. After changing Secret contents,
advance `backend.config.secretRevision` and upgrade with the complete values
and release image settings. This recreates the upgrade Job identity and rolls
all enabled serving roles so they read the new values. The public runtime endpoint serves only its
allowlisted settings with `no-store`; the same frontend image works across
installations. Browser tabs read changed settings on their next normal reload.

For compatible upgrades, [stage the public web assets](./recovery.md#compatible-web-updates)
before rolling out new frontend replicas.
Use maintenance for incompatible upgrades and retain verified backups. Do not
change database major versions in place or remove/reinstall the old chart as
an upgrade strategy. Follow the [recovery procedure](./recovery.md), preserving
old database/PVC ownership and credentials until the new release and restored
data have been verified.
