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

Email off requires no SMTP service, media off requires no object storage, and
CAPTCHA off requires no Valkey. Ordinary jobs still use pg-boss on the same
PostgreSQL database. Temporal is not required for single-worker parties.

GraphiQL, introspection and translation watching default to off. Enable them
explicitly for development. `GRAPHQL_SCHEMA_OUTPUT_PATH` optionally writes the
native generated schema. `FEEDBACK_URL` optionally supplies the public feedback
link. OpenTelemetry export is optional; see [tooling](./tooling-and-testing.md#opentelemetry).

## Database Readiness

A separate migration task applies native Drizzle SQL, finalizes retained data and
initializes pg-boss. Serving startup checks the packaged migration hashes and the
committed installation marker within a bounded startup budget. A failed gate
keeps the process unavailable. The private `/healthz` and `/ready` probes do not
expose credentials or migration details. Readiness depends only on enabled services.

Each process owns one bounded pool. Configure `DATABASE_MAX_CONNECTIONS` and
budget the total across all HTTP replicas, realtime, ordinary workers, migration
and administration. A bundled process shares its pool among its selected roles.
Configure connection and statement deadlines separately from party ownership
expiry; qualify them together under burst load before changing them.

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

[ADR 0018](../../architecture/adr/0018-support-media-on-quiz-questions.md) defines the accepted formats, transformation budgets, publication semantics, and retention windows. When media is enabled, quiz assets use a private S3-compatible bucket and signed delivery URLs. Disabling media removes storage clients and cleanup consumers; existing references remain in retained content.

Required media settings are `MEDIA_STORAGE_ENDPOINT`, `MEDIA_STORAGE_REGION`, `MEDIA_STORAGE_BUCKET`, `MEDIA_STORAGE_ACCESS_KEY_ID`, `MEDIA_STORAGE_SECRET_ACCESS_KEY`, `MEDIA_STORAGE_FORCE_PATH_STYLE`, `MEDIA_PUBLIC_BASE_URL`, `MEDIA_REQUIRE_HTTPS`, `MEDIA_ACCESS_TTL_SECONDS`, `MEDIA_PROCESSING_TIMEOUT_MS`, `MEDIA_PROCESSING_CONCURRENCY`, and `MEDIA_PROCESSING_MEMORY_LIMIT_MB`. Both credentials support the `_FILE` convention. The browser-visible delivery base URL may include a path; immutable keys are appended beneath it. Neither URL accepts embedded credentials, query parameters, or fragments. Set `MEDIA_REQUIRE_HTTPS=true` in public deployments to require HTTPS for both the storage API and delivery URL.

Read grants expire after the explicitly configured `MEDIA_ACCESS_TTL_SECONDS` (60–900 seconds; deployment default 300). Editor issuance requires current content permissions. Party media is projected only by the authoritative room to admitted participants for the visible current question. Realtime renewal checks current session, membership and round before publishing a new grant. Losing permission or party membership prevents renewal; previously issued bearer URLs remain usable until expiry. Treat their query strings as credentials and redact them from ingress, CDN, and tracing logs.

Processing runs synchronously with a per-process concurrency limit (1–8), a deadline (1,000–300,000 milliseconds), and a per-worker memory ceiling (256–4,096 MiB). Deployment examples explicitly use one worker, 120 seconds, and 1,024 MiB. Increase container memory to cover the Node application plus all concurrent processing workers; increasing concurrency without adjusting resources may cause the container to be terminated. The backend image includes FFmpeg, FFprobe, and `prlimit` from Debian's `ffmpeg` and `util-linux` packages. Host workflows require those commands on `PATH`, Linux resource-limit support, and a writable temporary directory. Sharp is installed with backend dependencies. Do not run the media processor against untrusted uploads without the worker resource limits.

### Development Media Services

The development media capability file starts SeaweedFS with a persistent `media-data` volume, authenticated S3 reads and writes, and development-only credentials in `docker/compose/media/s3.json`. Its S3 API is available on the private Compose network at `http://media-storage:8333` (not published on the host). The `pleey-media` bucket is created at startup. Use the [example environment](../../../../application/backend/.env.example) for a backend started on the host.

The separate `media-delivery` proxy exposes `http://pleey.localhost:8080/pleey-media/quiz/...` through Traefik. It preserves the signed browser-visible Host, escaped path, and complete query string so SeaweedFS validates every read. Response caching is disabled and every response uses `Cache-Control: private, no-store`. Unsigned, expired, and tampered URLs fail at the private origin. The proxy permits GET, HEAD, and OPTIONS, exposes browser CORS headers, and forwards byte ranges. Grants sign GET: use GET with a Range header to inspect or seek media; replaying a GET grant as HEAD fails signature verification. OPTIONS carries no media bytes and remains available for CORS. Bucket listing and public writes are unavailable.

After `docker compose -f docker/compose/development.yaml -f docker/compose/development.media.yaml up -d media-storage media-delivery`, build the media package with `pnpm --filter @pleey/backend-media... build`, then run `node docker/compose/media/verify-signed-delivery.cjs` from the repository root to check private origin access, signed GETs/ranges, expiry, tampering, HEAD replay, no-store headers, and CORS. This development-only check needs backend dependencies and access to the Compose container network; it uploads and removes one random probe object.

### Production Media Configuration

Provision a private bucket and a signed-read delivery route before deploying. Disable anonymous reads, public ACLs, and public bucket policies. Grant the backend credential only the object read/write/delete permissions needed for the `quiz/` prefix. `MEDIA_PUBLIC_BASE_URL` selects the exact browser-visible URL to sign with S3 Signature V4, not an unsigned public URL. Its host, escaped path, and full query must arrive unchanged at an origin that accepts that signed host and resolves that bucket path. For AWS S3, configure a direct HTTPS S3 bucket URL as the delivery base, or a proxy that preserves a host accepted by S3; do not rewrite a signature between an arbitrary CDN hostname and an S3 hostname. A custom S3-compatible gateway may accept the external hostname, as the development setup does.

Disable response caching on the entire media route, including existing cached objects and errors. Every read and range request must reach origin signature validation; `private, no-store` alone does not secure a CDN configured to ignore that header. Do not configure a CDN to replace viewer authorization with its own unrestricted origin credentials. This provider-neutral adapter does not implement CloudFront signed URLs or cookies. Cached delivery requires a separate CDN-native signer and viewer authorization before every cache hit, as described in ADR 0018.

Configure CORS for browser GET requests, allow the `Range` header, and expose `Content-Length`, `Content-Range`, `Accept-Ranges`, and `ETag`. Preserve object `Content-Type`, enforce `Cache-Control: private, no-store`, and forward `Range`/`If-Range` requests and `206 Partial Content` responses for seeking. Redact signature query strings from access logs. Verify valid GETs and byte ranges succeed while unsigned, expired, tampered, and HEAD replays of GET grants fail.
The Helm umbrella optionally installs SeaweedFS. Set runtime storage fields
under `backend.config.environment` and credentials under `backend.config.secrets`.
External S3-compatible providers use the same runtime adapter. Preserve signed
Host/path/query values through the configured delivery route and provision the
private bucket before accepting uploads.

The image includes FFmpeg, FFprobe, Sharp and native resource limits. The default
HTTP memory limit is 2 GiB for one processing worker plus the application;
change concurrency and memory budgets together. `/tmp` is explicitly writable
and bounded. Follow [deployment](../../deployment/index.md) for storage ownership,
secret rotation and restore.

### Failure Recovery and Existing Quiz Uploads

Uploads are published only after validation and optimization. A failed replacement leaves the question's previous media reference intact. The durable database asset ledger records pending and retired objects; the native pg-boss cleanup job runs every minute, expires unattached pending uploads after one hour, and removes retired assets after the 24-hour retirement grace period. Failed deletions remain eligible for retry, including after a restart. Restore storage connectivity or credentials before retrying failed saves; inspect backend errors and the asset ledger when cleanup remains overdue. Keep the ledger when restoring database backups and reconcile storage contents with it before deleting objects manually. Downloaded bytes cannot be recalled, and outstanding grants remain usable until expiry.
