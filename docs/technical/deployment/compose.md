# Production Compose

Download and extract the release's deployment bundle and `compose.images.env`.
Keep installation settings and secrets outside the release directory.

## Minimal installation

The base file runs PostgreSQL, separate HTTP/realtime/ordinary-worker processes,
the frontend and a TLS gateway. Email, media, imports and CAPTCHA are disabled by
default. No SMTP, S3, Valkey or Temporal service is required for this installation.

Create `installation.env`:

```dotenv
PLEEY_HOST=play.example.com
PLEEY_PUBLIC_ORIGIN=https://play.example.com
PLEEY_TRUSTED_PROXY_CIDRS=172.30.50.0/24
PLEEY_SECRETS_DIRECTORY=/srv/pleey/secrets
```

Choose a dedicated proxy CIDR that does not overlap other networks. Point the
public domain to this host. Ports 80 and 443 are published; database and runtime
ports stay private. Provision these files in the secrets directory:

| Files                               | Contents                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `postgres-password`, `database-url` | Matching password and `postgresql://pleey:PASSWORD@postgres:5432/pleey` URI; URL-encode password characters |
| `better-auth-secret`                | Cryptographically random secret containing at least 32 bytes                                                |
| `tls.crt`, `tls.key`                | Valid certificate chain for the public domain and matching private key                                      |

Keep the parent secrets directory private. Compose file secrets retain host
permissions: each mounted file must be readable by its container user. Backend
images run as UID/GID 1000. Certificate renewal happens outside Pleey; recreate
the gateway after rotation. Never commit credentials or put them in image layers
or command history.

```sh
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml pull
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml up -d --wait --wait-timeout 240
```

The `upgrade` task completes before serving roles start. Each role checks the
committed schema before becoming ready. Check `logs upgrade`, then the
failing role's logs if startup fails. HTTP and realtime each allow ten database
connections; the ordinary worker allows five. Budget additional connections when
changing replica counts. Run exactly one realtime instance in this release.

For an existing installation, follow [maintenance and recovery](recovery.md)
before upgrading. Retained media requires the same durable storage overlay on
the upgrade task, even when media delivery is disabled.

Create the first administrator through the dedicated image:

```sh
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml -f docker/compose/production.admin.yaml \
  run --rm --no-deps backend-admin bootstrap --email maintainer@example.org --name Maintainer
```

The command prompts for a password. See [account administration](../development/backend/administration.md)
for account listing, suspension, promotion and recovery when email is disabled.
The administration file is used for explicit commands; omit it from normal `up`.

## Optional capabilities

Add the corresponding files to every `pull`, `up`, `logs` and `down` invocation
for that installation. They enable the capability and configure only its required
services and credentials. Capabilities are resolved at process startup; recreate
all serving roles after changing them.

| Capability | Additional Compose file                  | Additional settings and secret files                                                                |
| ---------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Media      | `docker/compose/production.media.yaml`   | Also include one storage overlay below                                                              |
| Imports    | `docker/compose/production.imports.yaml` | Also include one storage overlay below                                                              |
| Email      | `docker/compose/production.email.yaml`   | `PLEEY_SMTP_HOST`, `PLEEY_SMTP_FROM`, optional port/security settings; `smtp-user`, `smtp-password` |
| CAPTCHA    | `docker/compose/production.captcha.yaml` | `cap-secret`, `valkey-url`, `valkey.conf`                                                           |

For example, append `-f docker/compose/production.storage.yaml -f docker/compose/production.media.yaml`
after the base file to enable media with S3 storage. Append
`-f docker/compose/production.imports.yaml` to enable imports using that same store.
Distributed parties are unavailable in this release.

### File storage

The `production.storage.yaml` overlay configures S3-compatible storage, with
SeaweedFS as its bundled default. Create `PLEEY_STORAGE_DIRECTORY` as a persistent
directory owned by UID/GID 1000. `storage.json` uses SeaweedFS's native `identities`
format with the matching credential pair and `Read`, `Write`, `List`, `Tagging`
and bucket-administration permissions. The bundled server creates the private
`pleey-media` bucket. Anonymous origin access must remain disabled.

For external S3-compatible storage, set `PLEEY_BUNDLED_STORAGE_REPLICAS=0`,
`PLEEY_STORAGE_ENDPOINT`, `PLEEY_STORAGE_BUCKET`, `PLEEY_STORAGE_REGION` and
`PLEEY_STORAGE_PUBLIC_ENDPOINT`. Use `PLEEY_STORAGE_VIRTUAL_HOST_STYLE=true`
only when the provider requires bucket hostnames. Keep
`PLEEY_STORAGE_REQUIRE_HTTPS=true` for browser delivery. The two
credential files remain required; bundled storage configuration and data are
unused. The public delivery endpoint must honor the signed S3 read requests.

For persistent filesystem storage, include
`docker/compose/storage.filesystem.yaml` instead of `production.storage.yaml`.
Set `PLEEY_FILES_DIRECTORY` to a persistent directory owned by UID/GID 1000.
HTTP and workers mount that same path. No S3 service or S3 credentials are needed.
Multi-host Compose deployments require a shared durable filesystem.

Bundled S3 storage uses HTTP on the private network; public signed delivery uses
the HTTPS gateway. See [storage and processing](../development/backend/storage-and-processing.md)
for permissions, native cleanup, limits and recovery.

Set `PLEEY_WORKER_REPLICAS` for a fixed number of ordinary-worker processes.
Each process consumes the enabled bindings with independent native concurrency
limits. For dedicated pools, define services using the same worker image and
set `WORKER_QUEUES` to their non-overlapping bindings. Keep maintenance and enabled
email capacity separate from expensive processing. The sum of per-process
database pools must fit the server's connection budget.

### Email and CAPTCHA

Email uses the configured external SMTP provider. Only the ordinary worker
receives SMTP credentials. Empty credential files are allowed when the provider
requires neither username nor password. TLS is required by default.

For bundled Valkey, provision a private ACL configuration:

```text
bind 0.0.0.0
protected-mode no
save ""
appendonly no
user default reset on nopass -@all +ping
user pleey on >PROVISIONED_PASSWORD ~* &* +@all
```

`valkey-url` contains the matching `redis://pleey:PASSWORD@valkey:6379` URI.
`cap-secret` is an independent random secret of at least 32 bytes. To use external
Valkey, set `PLEEY_BUNDLED_VALKEY_REPLICAS=0` and provide its authenticated URI
in `valkey-url`.

## Operations

Console logs and health work without an OpenTelemetry collector. Export to an
existing collector with `PLEEY_OTLP_ENDPOINT` when needed.

For updates, enter maintenance outside active parties, take a verified recovery
set, replace the release bundle and image settings, then recreate the upgrade
task and application with `up -d --force-recreate --wait`. Keep the Compose project
identity and data paths. A normal `down` preserves the database volume;
`down --volumes` destroys it. Never use development seeds or test scripts against
this installation. See [recovery](./recovery.md).
