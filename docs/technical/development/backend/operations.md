# Backend Operations and Recovery Delivery

## Runtime Configuration

Use [Compose](../../deployment/compose.md), the [backend chart values](../../../../charts/application/charts/backend/values.yaml)
or the [development environment example](../../../../application/backend/.env.example).
Settings are validated before clients start. Invalid explicit values fail startup.
Secrets support `NAME_FILE`; mounted secret files must be readable by the runtime user.

Every serving process requires PostgreSQL. HTTP, realtime and account administration
also require `BETTER_AUTH_SECRET` and `FRONTEND_URL`. Use one random secret of at
least 32 bytes across those roles, and the installation's exact public origin.
`FRONTEND_REQUIRE_HTTPS` defaults to true. HTTP additionally requires `APP_VERSION`.
Role-specific readers own remaining settings; application behavior does not depend
on a deployment profile.

Capabilities are immutable for the process lifetime. Set `PLEEY_CAPABILITY_EMAIL`,
`PLEEY_CAPABILITY_MEDIA`, `PLEEY_CAPABILITY_IMPORTS` and `PLEEY_CAPABILITY_CAPTCHA`
to `true` or `false`. Omitted capabilities are off. Restart all serving processes
after a change. The backend exposes the effective public booleans through
`/api/runtime-config`; clients cannot override them. `PLEEY_CAPABILITY_DISTRIBUTED_PARTIES=true`
is rejected in this release.

Email off requires no SMTP service. With both media and imports off, no file storage is required, and
CAPTCHA off requires no Valkey. Ordinary jobs still use pg-boss on the same
PostgreSQL database. Temporal is not required for single-worker parties.

GraphiQL, introspection and translation watching default to off. Enable them
explicitly for development. `GRAPHQL_SCHEMA_OUTPUT_PATH` optionally writes the
native generated schema. `FEEDBACK_URL` optionally supplies the public feedback
link. OpenTelemetry export is optional; see [tooling](./tooling-and-testing.md#opentelemetry).

## Database Readiness

A standalone upgrade task applies native Drizzle SQL, finalizes retained data and
initializes pg-boss. Serving startup checks the packaged migration hashes and the
committed installation marker within a bounded startup budget. A failed gate
keeps the process unavailable. The private `/healthz` and `/ready` probes do not
expose credentials or migration details. Readiness depends only on enabled services.

Each process owns one bounded pool. Configure `DATABASE_MAX_CONNECTIONS` and
budget the total across all HTTP replicas, realtime, ordinary workers, upgrade
and administration. A bundled process shares its pool among its selected roles.
Configure connection and statement deadlines separately from party ownership
expiry; qualify them together under burst load before changing them.
Ownership uses `REALTIME_LEASE_DURATION_MS` (8,000 ms by default), with native
renewal every third of the lease duration. A shorter lease detects loss sooner
but tolerates less database/process delay; preserve fencing and qualify both
healthy-load continuity and the crash-recovery gate when tuning it.

## Identity Recovery and Deployment

Better Auth owns cookie sessions and credentials. The browser never stores
access/refresh tokens. Explicit guest play creates a native anonymous account;
joining does not require signup or login. Session loss is distinct from an
unavailable session check. Protected-party passwords gate new admission, while
current membership permits reconnect without repeating the password.

[ADR 0028](../../architecture/adr/0028-unify-authentication-with-better-auth.md)
and [account administration](./administration.md) describe recovery and maintenance.
Password recovery remains available with email disabled through the admin image.
When email is enabled, HTTP accepts a native reset request and records delivery
atomically with its pg-boss job. Only the ordinary worker sends mail. Reset proofs
are one-use, expire after the configured lifetime (30 minutes by default), and
successful reset revokes sessions. An uncertain SMTP send can be delivered twice;
it never authorizes generating a second reset proof.

### Production Recovery Configuration

Enable `PLEEY_CAPABILITY_EMAIL` and configure `SMTP_HOST`, `SMTP_FROM`, and the
trusted `FRONTEND_URL`. Port 587 and required STARTTLS are the defaults;
`SMTP_SECURE=true` selects implicit TLS. Configure the matching port for the provider.
`SMTP_USER` and `SMTP_PASSWORD` must be supplied together when required.
Use Secret references under `backend.config.secrets`, and the explicit CA bundle
for private TLS authorities. Do not disable certificate validation.

Advance `backend.config.secretRevision` and roll the workload after rotating
mounted credentials. Reset links use only the configured public origin, never
request-derived hosts.

### Development Mail Capture

Add `docker/compose/development.email.yaml` to development Compose. Its Mailpit
service captures mail on port 1025 and exposes its UI on `127.0.0.1:8025`.
Production uses an existing SMTP provider. Isolated browser qualification uses
TLS-enabled Mailpit to verify actual delivery.

## Signup and Recovery CAPTCHA

Enable `PLEEY_CAPABILITY_CAPTCHA` to use embedded Cap with local assets. Configure
an independent `CAP_SECRET` of at least 32 bytes and `VALKEY_URL` (`redis://` or
`rediss://`). Disabled installations need neither setting. Store failures reject
protected operations instead of bypassing proof validation.

The widget posts to `/api/identity/captcha/{action}/challenge` and `/redeem`, where
`action` is `signup` or `password-recovery`. It sends the redeemed one-use proof
in `x-pleey-captcha` to the native authentication endpoint. Proofs are bound to
the action. Challenge and verification expiration and budgets are owned by the
[CAP adapter](../../../../application/backend/src/modules/identity/src/infrastructure/captcha/cap-captcha-adapter.ts).
Rotate the secret through explicit Secret references and a workload rollout;
outstanding proofs may need to be recreated.

Authentication keeps Better Auth's native IP limiter plus account-specific
PostgreSQL counters. API and party admission have separate limits. In-room
messages use Colyseus's local budget; accepted answers do not issue a separate
remote rate-limit query. Shared-network allowances require the release load test,
including a 200-player party; the defaults are not unlimited admission.

### Trusted Ingress Addresses

Set `TRUSTED_PROXY_CIDRS` to only controlled proxy addresses or CIDRs; the proxy
must sanitize forwarded headers. Empty or omitted values trust only the socket
peer. Broad universal trust is rejected. This determines HTTP limit identities
and native session IP metadata. Realtime's physical connection checks rely on
its configured same-origin gateway boundary. Do not expose private runtime ports
outside the configured network policy.

## Quiz Media Operations

Media and imports use durable submissions and ordinary workers. One OpenDAL-backed
storage interface supports S3-compatible services and persistent filesystem.
Current authorization, private delivery, bounded processing and protected cleanup
apply to both providers. See [file storage and durable processing](./storage-and-processing.md)
for settings, limits, worker pools, retention and recovery.

## Ordinary worker diagnosis

Use the runbook shipped with the deployed release. Record the image digests,
schema version, affected queue, replica counts and time range. Check readiness
and worker logs for `DURABLE_JOBS_OPERATION_FAILED` or
`DURABLE_JOBS_OPERATION_WARNING`. With read access to Pleey's database, take
two samples across a monitoring interval. These native summaries work with
external export disabled.

```sql
SELECT name, monitor_on, ready_count, ready_oldest_seconds, active_count,
       deferred_count, failed_count
FROM pgboss.queue ORDER BY name;

SELECT count(*) AS clients, current_setting('max_connections') AS maximum,
       count(*) FILTER (WHERE wait_event_type = 'Lock') AS waiting_on_locks
FROM pg_stat_activity WHERE backend_type = 'client backend';
```

- **Ready count and wait age rising.** Verify that a ready worker binds the
  queue, that monitoring advances and that completions continue. Check CPU
  throttling, memory, connection waits, storage latency and provider limits.
  If a dependency is saturated, restore it or lower per-Pod concurrency first.
  With measured spare capacity, increase the fixed count or the HPA ceiling
  within budget. Check that age falls and game latency stays within limits.
- **Active work stops advancing.** Inspect the affected Pod's termination
  events, subprocess timeouts and downstream errors. Preserve a healthy
  consumer. A terminating worker stops claiming and gives pg-boss up to
  20 seconds to settle work. Allow for shutdown overhead in the Pod grace
  period. Let native expiry, retry and reconciliation finish interrupted work.
  Check the submission or handover receipt before taking another action.
  Never reset a job's state or replay an uncertain side effect by hand.
- **Failed delivery or exhausted processing.** Restore SMTP, Temporal or private
  storage connectivity and check whether retries remain. For an uncertain mail
  send, check provider acceptance and the existing proof lifetime. For a start
  delivery, check the operation's workflow ID and reconciliation status.
  For a terminal import or media failure, check the authorized submission,
  correct the input or dependency and explicitly submit again only when a new
  request is intended. Keep private bytes and reset links out of diagnostics.
- **Drain deferred.** Check eligible destination capacity, PostgreSQL, Valkey,
  Temporal and route readiness. Keep the source available. Restore the missing
  prerequisite and confirm the same drain advances through reconciliation.
  Follow [distributed operations](../../deployment/kubernetes.md#distributed-parties)
  before removing any worker. Ordinary queue replicas cannot replace game
  capacity.

### Autoscaler holds its count

Only for an [autoscaled pool](../../deployment/kubernetes.md#ordinary-jobs),
use the release namespace and generated Deployment name. These examples use
release and namespace `pleey`.

```sh
kubectl -n pleey describe hpa pleey-backend-worker-maintenance
kubectl -n pleey get deployment pleey-backend-worker-maintenance
kubectl get --raw '/apis/external.metrics.k8s.io/v1beta1/namespaces/pleey/pleey_worker_demand?labelSelector=worker_pool%3Dpleey-backend-worker-maintenance'
```

```sql
SELECT DISTINCT ON (name) name, captured_on, now() - captured_on AS age,
       ready_count, active_count, ready_oldest_seconds
FROM pgboss.queue_stats ORDER BY name, captured_on DESC;
```

Compare HPA selectors with the current pool and binding labels. Expect one
fresh value for that pair. If snapshots stop, check supervisor rollout, clock
skew, lock waits and statement timeouts. If snapshots advance, check OTLP
egress, Prometheus ingestion and rule evaluation, then the adapter API.
Restore the missing observation and confirm demand reappears. Allow for
stabilization and CPU demand before expecting reduction. Keep sufficient
fixed capacity during an extended outage. Never substitute zero for missing
observations.
