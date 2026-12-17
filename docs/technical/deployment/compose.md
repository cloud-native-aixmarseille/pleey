# Production Compose

Download `pleey-deployment.tar.gz` and `compose.images.env` from the same
release into a clean directory. For a [remote test installation](./qualification.md#remote-test-installation),
use the matching pair from the selected CI run. Extract the public files
with permissions that allow the container users to read mounted configuration.

```sh
(umask 022 && tar -xzf pleey-deployment.tar.gz)
```

Keep the full `docker/compose/` tree together. Run the commands below from
the extracted directory with `compose.images.env` alongside `docker/`.
Keep installation settings and secrets outside the release directory. Replace
`installation.env` in the examples with the path to your settings file.

## Minimal installation

The base file runs PostgreSQL, separate HTTP/realtime/ordinary-worker processes,
the frontend and a TLS gateway. Email, media, imports, CAPTCHA and distributed
parties are disabled by default. This installation needs no SMTP, S3, Valkey
or Temporal service.

Create `installation.env`:

```dotenv
PLEEY_HOST=play.example.com
PLEEY_PUBLIC_ORIGIN=https://play.example.com
PLEEY_TRUSTED_PROXY_CIDRS=172.30.50.0/24
PLEEY_SECRETS_DIRECTORY=/srv/pleey/secrets
```

Choose a dedicated proxy CIDR that does not overlap other networks. Point the
public domain to this host. Compose publishes ports 80 and 443 by default.
Database and runtime ports stay private. Set `PLEEY_PUBLIC_ORIGIN` to the HTTPS
address that players use. For example, if you publish HTTPS on port 18443,
set `PLEEY_HTTPS_PORT=18443` and `PLEEY_PUBLIC_ORIGIN=https://play.example.com:18443`.
HTTP links to the configured host retain their path and query on that origin.

Provision these files in the secrets directory:

| Files                               | Contents                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `postgres-password`, `database-url` | Matching password and `postgresql://pleey:PASSWORD@postgres:5432/pleey` URI; URL-encode password characters |
| `postgres-admin-password`           | Independent PostgreSQL bootstrap administrator password; never mounted into serving roles                   |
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
changing replica counts. Run exactly one realtime instance when distributed
parties are disabled. The application database role has no cluster-administration
privileges; database provisioning uses the separate administrator credential.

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

| Capability          | Additional Compose file                      | Additional settings and secret files                                                                |
| ------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Media               | `docker/compose/production.media.yaml`       | Also include one storage overlay below                                                              |
| Imports             | `docker/compose/production.imports.yaml`     | Also include one storage overlay below                                                              |
| Email               | `docker/compose/production.email.yaml`       | `PLEEY_SMTP_HOST`, `PLEEY_SMTP_FROM`, optional port/security settings; `smtp-user`, `smtp-password` |
| CAPTCHA             | `docker/compose/production.captcha.yaml`     | `cap-secret`, `valkey-url`, `valkey.conf`                                                           |
| Distributed parties | `docker/compose/production.distributed.yaml` | See distributed setup below; requires Valkey, Temporal and fleet control                            |

For example, append `-f docker/compose/production.storage.yaml -f docker/compose/production.media.yaml`
after the base file to enable media with S3 storage. Append
`-f docker/compose/production.imports.yaml` to enable imports using that same store.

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

## Distributed parties

Use the distributed overlay with the same project name for every invocation.
The host running release commands needs the supported Node version and the
native `flock` command. Run those commands from one management host using one
persistent state directory per installation. The directory serializes Compose
changes; party ownership remains in PostgreSQL.

The Temporal deployment name defaults to `<COMPOSE_PROJECT_NAME>-coordination`.
Set `PLEEY_TEMPORAL_DEPLOYMENT_NAME` explicitly when recovering under a different
Compose project name. Preserve the original value and namespace so retained
workflows keep their existing task queues and version routing.

Add these installation settings:

```dotenv
COMPOSE_PROJECT_NAME=pleey
PLEEY_REALTIME_REPLICAS=2
PLEEY_DOCKER_SOCKET_GID=REPLACE_WITH_SOCKET_GROUP_ID
```

Read the socket's group with `stat -c %g /var/run/docker.sock`. Only fleet control
mounts that socket; it requires permission to inspect containers and execute
their bounded lifecycle command. Treat its Docker access as host administration.
Realtime, HTTP and ordinary workers receive no platform credentials.

Provision `fleet-control-token` and `temporal-postgresql-password` as independent
random secrets. Provision the Valkey files described above, even when CAPTCHA is
disabled. The bundled Temporal service uses separate persistence and visibility
databases and a restricted role on the existing PostgreSQL server. Its schema
and namespace tasks run before distributed workers start.

For a fresh installation:

```sh
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml -f docker/compose/production.distributed.yaml \
  up -d
node docker/compose/distributed.mjs coordination /srv/pleey/compose-state \
  --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml -f docker/compose/production.distributed.yaml
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml -f docker/compose/production.distributed.yaml \
  up -d --wait --wait-timeout 240
```

The second command starts an immutable coordination version and promotes it
through Temporal's native API. Wait for all realtime processes only after that
registration: initial routing may require the native reconciliation schedule.
Keep the release's `PLEEY_RELEASE_VERSION` and
matching image references from `compose.images.env`; a build identifier cannot
be reused for different code. The dedicated short pg-boss pool delivers
coordination starts separately from ordinary background processing.

Traefik routes each live room to its worker. Fleet control publishes its
installation-owned route files atomically and verifies reachability before
admission. Workers' control endpoints remain on loopback. Several parties share
each realtime process; increasing the replica count adds placement capacity.
Healthy parties stay where they are. Sustained occupancy near a configured
worker budget can trigger one selective handover when another worker has
headroom. The shared [capacity policy](../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#decision)
requires fresh observations, stabilization and a cooldown; it does not select
Compose replica counts.

### Change worker counts or replace images

Change `PLEEY_REALTIME_REPLICAS` in the installation settings, then run:

```sh
node docker/compose/distributed.mjs realtime /srv/pleey/compose-state \
  --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml -f docker/compose/production.distributed.yaml
```

The command prepares overlap capacity when images or runtime settings change,
then uses native Compose `pre_stop` hooks to transfer parties before removing
the exact old container. Reduction may be deferred if the final fleet lacks
capacity or a dependency is unavailable. The command retries within a bounded
budget. A failed or interrupted command may have completed some effects; rerun
it to reconcile current containers and durable operations.

Use the same command with the desired retained count to cancel a deferred
reduction. The explicit `cancel` action also cancels retained drains. Cancellation
does not undo a committed party transfer. Forced Engine stops and host loss
follow crash recovery: parties recover automatically and wait for the host to
continue.

Compose uses configured replica counts. Load-based count selection is supplied
by the Kubernetes integration. Use the wrapper for distributed count/image
changes; direct `up --force-recreate` does not prepare replacement capacity.

### Coordination versions and external services

Run the `coordination` action for a compatible new release before replacing
realtime processes. It promotes the new version for new operations, retains old
executables for pinned operations, and removes only versions Temporal reports
as drained. Both `coordination` and `retire` retry a failed deployment read for
up to one minute, within the existing 15-minute wait for `coordination`.
If the read still fails, the command exits and leaves the remaining workers running.
Run the `retire` action with the same arguments to reconcile their removal later.
Do not delete retained coordination containers or reset workflows to finish an
upgrade. Database-incompatible releases use the maintenance procedure below.

To use a dedicated PostgreSQL server for bundled Temporal, append
`docker/compose/temporal.postgresql.yaml`, set
`PLEEY_TEMPORAL_POSTGRES_HOST`, and provision the configured restricted role and
both databases there. Use the same `temporal-postgresql-password` secret; the
application role is not used for Temporal schema changes.

To use an existing Temporal service instead, append
`docker/compose/temporal.external.yaml`, set `PLEEY_TEMPORAL_ADDRESS` and
`PLEEY_TEMPORAL_NAMESPACE`, and provision `temporal-api-key`. TLS is enabled by
default. The namespace must already exist; the overlay checks it and disables
the bundled server and schema provisioning. An empty API-key file is permitted
only when the selected service requires no API key.

Keep all selected overlays on subsequent commands. Follow
[backup and recovery](recovery.md) before changing persistence or installation
identity.

## Operations

For compatible upgrades, follow the [web asset retention procedure](./recovery.md#compatible-web-updates)
before replacing the frontend image.

Console logs and health work without an OpenTelemetry collector. Export to an
existing collector with `PLEEY_OTLP_ENDPOINT` when needed.

For updates, enter maintenance outside active parties, take a verified recovery
set, replace the release bundle and image settings, then recreate the upgrade
task and application with `up -d --force-recreate --wait`. Keep the Compose project
identity and data paths. A normal `down` preserves the database volume;
`down --volumes` destroys it. Never use development seeds or test scripts against
this installation. See [recovery](./recovery.md).
