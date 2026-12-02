# Backend Operations and Recovery Delivery

## Runtime Configuration

Runtime configuration has no fallback values and does not select behavior from `NODE_ENV`; see the [configuration decision in ADR 0009](../../architecture/adr/0009-harden-identity-recovery-and-sessions.md#explicit-runtime-configuration). Missing required settings fail startup. Supply values through [Compose](../../../../docker/compose/development.yaml), the [backend chart](../../../../charts/application/charts/backend/README.md), or an explicitly loaded environment based on [`.env.example`](../../../../application/backend/.env.example). Updating an existing deployment requires supplying the settings that previously relied on application defaults.

Required settings cover the application version and environment name, server port and CORS origins, both JWT signing secrets and lifetimes, database and Valkey URLs, CAPTCHA signing secret, recovery settings below, `PARTY_SESSION_RECOVERY_WINDOW_MS`, and `PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES`. Set `TRUSTED_PROXY_CIDRS` explicitly, using an empty value when there are no trusted proxies.

Set each behavior flag to `true` or `false`: `GRAPHQL_GRAPHIQL_ENABLED`, `GRAPHQL_INTROSPECTION_ENABLED`, `I18N_WATCH_ENABLED`, `OTEL_CONSOLE_DIAGNOSTICS_ENABLED`, `OTEL_CONSOLE_EXPORTERS_ENABLED`, and `OTEL_CONSOLE_LOGS_ENABLED`. The optional `GRAPHQL_SCHEMA_OUTPUT_PATH` enables writing the generated schema to a file; omitting it keeps the schema in memory. Translation assets resolve relative to the application module in source and compiled builds.

`API_BASE_URL`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`, and paired SMTP credentials are genuinely optional. Secrets support the existing `NAME_FILE` convention. `JWT_REFRESH_SECRET` must be supplied explicitly, independently of the access-token signing key.

## Database Readiness

HTTP startup validates the exact committed migration names and checksums from
its packaged release before creating Nest. The dedicated migration role waits
for an authenticated database connection, then runs the native Prisma command.
Both checks are bounded to 120 seconds, use one connection and at most five
seconds per attempt, and log sanitized diagnostics. Kubernetes Secret mounting
is an earlier prerequisite with its own Pod events.

Configure the database URI under `backend.config.secrets.DATABASE_URL` and any
private CA through `backend.config.caBundleSecret`. The migration Job and HTTP
role share those references. See [deployment and recovery](../../deployment/index.md).

## Identity Recovery and Deployment

The identity and session model, auditing, revocation, and recovery-delivery design are specified in [ADR 0009](../../architecture/adr/0009-harden-identity-recovery-and-sessions.md).

### Production Recovery Configuration

Recovery requires the following values in every environment:

- `FRONTEND_URL`: the trusted frontend origin. Set `FRONTEND_REQUIRE_HTTPS=true` for public deployments to reject HTTP links. Reset links never derive their origin from request headers.
- `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM`: the delivery server, explicit port, and sender.
- `SMTP_SECURE` selects implicit TLS, usually on port `465`; `SMTP_REQUIRE_TLS` requires STARTTLS when implicit TLS is disabled. Both flags are explicit. Public deployments must enable encryption.
- `SMTP_USER` and `SMTP_PASSWORD` together when authentication is required. `SMTP_PASSWORD_FILE` is also supported through the existing environment reader.
- `PASSWORD_RESET_TOKEN_LIFETIME_MINUTES`: a required positive integer. Compose and Helm supply `30`.

Configure SMTP runtime settings under `backend.config.environment` and paired
credentials under `backend.config.secrets`. Provision or reuse the SMTP service
outside the application chart. Private CAs belong in the explicit CA bundle.
Changing a credential requires advancing `backend.config.secretRevision` and
rolling the workload. TLS certificates must cover the configured SMTP hostname.

### Development Mail Capture

Development Compose sends mail to `mailpit:1025`. Its UI is bound to
`127.0.0.1:8025` on the host. This service captures mail without delivering it.
Production Compose uses the explicitly configured external SMTP provider.
The isolated production tests use TLS-enabled Mailpit to verify actual delivery.

## Signup and Recovery CAPTCHA

[ADR 0009](../../architecture/adr/0009-harden-identity-recovery-and-sessions.md) selects embedded Cap with local assets and no browser instrumentation. Both `register` and `forgotPassword` require a `captchaToken`; the signed-in security page also uses the protected recovery action.

Configure `CAP_SECRET` (at least 32 random bytes) or `CAP_SECRET_FILE`, consistently across backend replicas. `VALKEY_URL` or `VALKEY_URL_FILE` supplies the shared Redis-compatible store and is required in every environment. Valkey holds expiring challenge nonces, hashed verification token keys, and pseudonymized request counters. Unavailable storage rejects CAPTCHA operations; it never bypasses verification.

Provision the signing key in a Kubernetes Secret and reference it through
`backend.config.secrets.CAP_SECRET`, using the documented Secret name and key.
The chart mounts it as `CAP_SECRET_FILE`. Advance
`backend.config.secretRevision` when rotating it so all backend replicas restart.
Rotation invalidates outstanding challenges; short-lived issued verification
tokens expire independently in Valkey. Development Compose supplies an explicitly
development-only default key. Production installations supply their own key.

### Endpoints and Limits

The widget uses `POST /api/identity/captcha/{action}/challenge` and `POST /api/identity/captcha/{action}/redeem`, where `action` is `signup` or `password-recovery`. Challenges expire after two minutes. Redeemed verification tokens expire after five minutes and can be consumed only once for the matching action. An invalid or failed form submission needs a fresh verification.

Per action and client address, the backend permits 30 challenge requests per minute, 30 redemption requests per minute, and 10 protected submissions per ten minutes. The existing recovery delivery cooldown remains in force. Ingress limits should additionally cover request volume and body size before requests reach the application.

### Trusted Ingress Addresses

`TRUSTED_PROXY_CIDRS` is required and accepts a comma-separated list of trusted proxy IP addresses or CIDR ranges. The chart exposes it as `backend.config.environment.TRUSTED_PROXY_CIDRS`. Set it explicitly to an empty value for direct access. When behind ingress, set only the actual ingress addresses or controlled network ranges; the ingress must sanitize forwarded headers. The backend rejects universal CIDR ranges and blanket trust values.

With an explicitly empty trusted-proxy list, forwarded headers are ignored and clients behind the same proxy share its request limits. This prevents arbitrary client headers from selecting the rate-limit identity. The setting also affects session IP display and Express's forwarded protocol/hostname resolution.

## Quiz Media Operations

[ADR 0018](../../architecture/adr/0018-support-media-on-quiz-questions.md) defines the accepted formats, transformation budgets, publication semantics, and retention windows. Quiz assets use an existing private S3-compatible bucket and signed delivery URLs; avatars retain their existing storage.

Required media settings are `MEDIA_STORAGE_ENDPOINT`, `MEDIA_STORAGE_REGION`, `MEDIA_STORAGE_BUCKET`, `MEDIA_STORAGE_ACCESS_KEY_ID`, `MEDIA_STORAGE_SECRET_ACCESS_KEY`, `MEDIA_STORAGE_FORCE_PATH_STYLE`, `MEDIA_PUBLIC_BASE_URL`, `MEDIA_REQUIRE_HTTPS`, `MEDIA_ACCESS_TTL_SECONDS`, `MEDIA_PROCESSING_TIMEOUT_MS`, `MEDIA_PROCESSING_CONCURRENCY`, and `MEDIA_PROCESSING_MEMORY_LIMIT_MB`. Both credentials support the `_FILE` convention. The browser-visible delivery base URL may include a path; immutable keys are appended beneath it. Neither URL accepts embedded credentials, query parameters, or fragments. Set `MEDIA_REQUIRE_HTTPS=true` in public deployments to require HTTPS for both the storage API and delivery URL.

Read grants expire after the explicitly configured `MEDIA_ACCESS_TTL_SECONDS` (60–900 seconds; deployment default 300). Issuance requires an authorized editor or the actual party host; question media is presented on the host stage and in the editor only, so joined players and guests never receive media grants. Clients renew grants while their session and access remain valid. Losing editor permission or host ownership prevents renewal; previously issued bearer URLs remain usable until expiry. Treat their query strings as credentials and redact them from ingress, CDN, and tracing logs.

Processing runs synchronously with a per-process concurrency limit (1–8), a deadline (1,000–300,000 milliseconds), and a per-worker memory ceiling (256–4,096 MiB). Deployment examples explicitly use one worker, 120 seconds, and 1,024 MiB. Increase container memory to cover the Node application plus all concurrent processing workers; increasing concurrency without adjusting resources may cause the container to be terminated. The backend image includes FFmpeg, FFprobe, and `prlimit` from Debian's `ffmpeg` and `util-linux` packages. Host workflows require those commands on `PATH`, Linux resource-limit support, and a writable temporary directory. Sharp is installed with backend dependencies. Do not run the media processor against untrusted uploads without the worker resource limits.

### Development Media Services

Compose starts SeaweedFS with a persistent `media-data` volume, authenticated S3 reads and writes, and development-only credentials in `docker/compose/media/s3.json`. Its S3 API is available on the private Compose network at `http://media-storage:8333` (not published on the host). The `pleey-media` bucket is created at startup. Use the [example environment](../../../../application/backend/.env.example) for a backend started on the host.

The separate `media-delivery` proxy exposes `http://pleey.localhost:8080/pleey-media/quiz/...` through Traefik. It preserves the signed browser-visible Host, escaped path, and complete query string so SeaweedFS validates every read. Response caching is disabled and every response uses `Cache-Control: private, no-store`. Unsigned, expired, and tampered URLs fail at the private origin. The proxy permits GET, HEAD, and OPTIONS, exposes browser CORS headers, and forwards byte ranges. Grants sign GET: use GET with a Range header to inspect or seek media; replaying a GET grant as HEAD fails signature verification. OPTIONS carries no media bytes and remains available for CORS. Bucket listing and public writes are unavailable.

After `docker compose -f docker/compose/development.yaml up -d media-storage media-delivery`, build the media package with `pnpm --filter @pleey/backend-media... build`, then run `node docker/compose/media/verify-signed-delivery.cjs` from the repository root to check private origin access, signed GETs/ranges, expiry, tampering, HEAD replay, no-store headers, and CORS. This development-only check needs backend dependencies and access to the Compose container network; it uploads and removes one random probe object.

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

Uploads are published only after validation and optimization. A failed replacement leaves the question's previous media reference intact. The durable database asset ledger records pending and retired objects; the cleanup worker scans every minute, expires unattached pending uploads after one hour, and removes retired assets after the 24-hour retirement grace period. Failed deletions remain eligible for retry, including after a restart. Restore storage connectivity or credentials before retrying failed saves; inspect backend errors and the asset ledger when cleanup remains overdue. Keep the ledger when restoring database backups and reconcile storage contents with it before deleting objects manually. Downloaded bytes cannot be recalled, and outstanding grants remain usable until expiry.
