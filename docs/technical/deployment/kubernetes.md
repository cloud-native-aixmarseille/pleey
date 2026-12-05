# Kubernetes installation

Use the supported Kubernetes and Helm versions pinned in
[`mise.toml`](../../../mise.toml). The `pleey` umbrella chart owns application
workloads and optional PostgreSQL, Valkey and SeaweedFS services. Use a dedicated
namespace for each installation. Shared
controllers, CRDs, the Gateway and certificate are separately managed cluster
prerequisites. An existing compatible installation of those prerequisites can
be reused; do not install a second controller for each Pleey release.

## Shared prerequisites

Use the exact upstream versions in
[`create-kubernetes-cluster.sh`](../../../scripts/test-utils/create-kubernetes-cluster.sh)
as the qualification reference for Gateway API, Traefik and CloudNativePG.
Its Kind and Cilium setup belongs to tests; retain your cluster's supported CNI.
An enforcing NetworkPolicy implementation is required for the chart's isolation
guarantees. Cluster-scoped prerequisites require cluster administrator access.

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

Use the release's `helm-images.json` and one installation values file. Settings
follow the component scopes:

- `backend.config`: shared typed runtime settings, Secret references, optional
  CA bundle and `secretRevision`.
- `backend.roles`: HTTP, realtime, ordinary worker, bundle, upgrade and admin
  image settings. HTTP and ordinary workers may use multiple replicas. Realtime
  permits exactly one replica. Enable `bundle` and disable HTTP/realtime/worker
  to colocate those roles in one process. Both arrangements use PostgreSQL.
- `frontend-web`: immutable browser delivery, its image and workload settings.
- `postgresql`, `valkey`, `seaweedfs`: native upstream chart settings.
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

The minimal chart disables email, media, imports and CAPTCHA. Enable each through
`backend.config.environment.PLEEY_CAPABILITY_<NAME>` and configure its provider.
CAPTCHA needs `CAP_SECRET` and `VALKEY_URL`; media or imports needs a storage
provider. S3 requires its two credential references; filesystem requires a
persistent volume accessible to HTTP and workers. Enable the corresponding upstream chart only when using its bundled
service. An external provider uses the same application settings. Disabled
capabilities do not require unused Secrets or services.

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
External S3 buckets must exist before accepting uploads.

For filesystem storage, set `backend.config.environment.FILE_STORAGE_PROVIDER`
to `filesystem`, configure `FILE_STORAGE_FILESYSTEM_ROOT`, and set
`backend.config.fileStorageVolume.existingClaim` plus its matching `mountPath`.
Use an externally provisioned persistent claim with access modes matching all
readers/writers. Keep `seaweedfs.enabled=false` and `routing.media.enabled=false`.
Independent pods on multiple nodes require shared durable storage.

Configure fixed ordinary-worker pools under `backend.roles.worker.pools`.
Each entry has `queues`, `replicas`, optional per-binding `concurrency`,
resources and a database connection budget. Supported logical bindings are
`maintenance`, `email`, `imports` and `media`; each includes its native failure
and reconciliation consumers. Every enabled binding belongs to exactly one
pool definition. Pools use separate Deployments and one worker image. The
[capability example](../../../charts/application/ci/capabilities-values.yaml)
reserves maintenance/email capacity. This release uses fixed counts; autoscaling
comes in its separately planned phase.

See [storage and processing](../development/backend/storage-and-processing.md)
for provider settings, connection budgeting and retention.

## Installation and changes

```sh
helm install pleey CHART_ARCHIVE --namespace pleey --create-namespace \
  -f installation-values.yaml -f helm-images.json \
  --wait --wait-for-jobs --timeout 5m
helm test pleey --namespace pleey \
  --filter name=pleey-test-backend,name=pleey-test-frontend
```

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

Use maintenance for incompatible upgrades and retain verified backups. Do not
change database major versions in place or remove/reinstall the old chart as
an upgrade strategy. Follow the [recovery procedure](./recovery.md), preserving
old database/PVC ownership and credentials until the new release and restored
data have been verified.
