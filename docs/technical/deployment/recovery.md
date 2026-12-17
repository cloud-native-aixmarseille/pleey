# Maintenance and recovery

Keep the release manifest, tested configuration, secrets, database backup and
matching object-storage backup as one recovery set. Protect backups as user
data. Test restoration into an isolated installation before relying on them.

## Compatible web updates

The [optional installation](../../usage/installation.md) opens the same HTTPS
origin and uses the same server contracts as a tab. Keep the public host and
root path stable. Revalidate the manifest and icons. Bypass shared caches for
HTML, runtime configuration, authentication, GraphQL, private media and realtime
traffic. Only content-hashed public files under `/assets/` get immutable caching.

An open tab or installed window may first request an older lazy route after a
deployment. For a compatible cutover, collect `/usr/share/nginx/html/assets/`
from each supported frontend image by digest. Keep just those public files,
preserve names and reject collisions with different bytes. Mount the combined
directory read-only at `/usr/share/nginx/html/retained/assets` on each web
replica. Nginx looks in the current build first. A missing chunk returns 404.

For example, add this Compose override with `PLEEY_PUBLIC_ASSETS` pointing to
the prepared absolute directory on the host.

```yaml
services:
  frontend-web:
    volumes:
      - ${PLEEY_PUBLIC_ASSETS:?}:/usr/share/nginx/html/retained/assets:ro
```

On Kubernetes, mount the same read-only directory through the deployment
overlay or serve the combined `/assets/` directory at the gateway. Keep it
outside the database and user-upload volumes. Before serving new HTML, verify
that every public route to assets can serve hashes from both builds. A single
cutover to a prepared web pool avoids mixed replicas. Keep required files for
the full supported client and rollback window. Recheck both sets on rollback.
If the files or compatible server contracts cannot be retained, schedule
maintenance outside active games. Do not rely on a warm browser cache.

When diagnosing a broken shortcut, compare the computed manifest identity to
the public origin root. Follow the [replacement steps](../../usage/installation.md#remove)
after the party. Never clear browser data or move cookies to repair a shortcut.

## Upgrade failure

The `upgrade` image runs reviewed SQL through native Drizzle, converts retained
identity and media data, and initializes pg-boss queues. Serving roles verify the exact native
migration journal and the committed data-ready marker before accepting work.
A PostgreSQL advisory lock serializes deployment. Application replicas never
apply migrations themselves.

Treat a change to the native queue schema as a maintenance upgrade even when
the Drizzle journal is unchanged. Check the [queue migration compatibility
note](../architecture/adr/0044-isolate-release-migrations-from-serving-code.md#queue-schema-upgrade-2026-12-17)
before rolling back. When the old workers cannot open the new queue schema,
restore the matching pre-upgrade recovery set before restarting them.

The upgrade command waits up to ten minutes for native background index builds.
On `DATABASE_QUEUE_MIGRATION_INCOMPLETE`, keep serving roles stopped and inspect
the upgrade logs, database permissions, disk space and `pgboss.bam` statuses.
Resolve failed or rejected commands with the database administrator before
retrying. Never mark a command complete manually.

Back up the matching database and files, then stop existing writers before an
incompatible upgrade. If the source contains question, theme or played media in
the database, configure durable S3-compatible or filesystem storage for the
upgrade command, even when media delivery is disabled. It checks storage before
changing the installation, verifies converted files before publishing references,
and retains recoverable originals on failure. Fresh installations without media
or imports require no storage. Current avatars remain in the database.

Inspect the failed task's logs and database state. Resolve the cause and rerun
the same release's `deploy` command. Native schema transactions roll back on
failure; data finalization is explicitly resumable and preserves already replaced
credentials. A journal mismatch requires recovering the matching verified schema
and history, or deploying a reviewed corrective migration. Do not manufacture
checksums, skip provenance checks or mark unfinished work complete.

Include the installation's storage overlay in upgrade and restore commands when
needed (`production.storage.yaml` or `storage.filesystem.yaml`). Provision and
start that storage before the task. Reuse its settings, credentials and volume;
there is no temporary storage fallback. An existing backlog can extend the
maintenance window. Set `backend.roles.upgrade.activeDeadlineSeconds` and the
Helm client timeout to the planned budget; the Job defaults to one hour.

For Compose, rerun the dedicated task:

```sh
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml run --rm upgrade
```

For Kubernetes, retain failure diagnostics, delete the failed release upgrade
Job and rerun the documented Helm upgrade to recreate its deterministic identity.
Do not edit an immutable Job command in place. The matching upgrade image also
accepts `status`, which checks committed readiness without applying changes.

## Backup and restore

Enter maintenance and stop HTTP, realtime and ordinary workers before a coordinated
database/media backup. Finish active parties before a planned maintenance cutover.
Use native PostgreSQL tooling matching the server. Write a new database dump to
a private `.partial` file, verify it with `pg_restore --list`, then rename it
into the new recovery set. Never overwrite the previous usable backup before
the new one succeeds. Verify available disk space and restrict file permissions.

For CloudNativePG, obtain the current primary rather than assuming a pod suffix:

```sh
primary=$(kubectl -n pleey get cluster pleey-postgresql -o jsonpath='{.status.currentPrimary}')
umask 077
kubectl -n pleey exec "$primary" -c postgres -- \
  pg_dump -Fc -d pleey > recovery.dump.partial
kubectl -n pleey exec -i "$primary" -c postgres -- \
  pg_restore --list < recovery.dump.partial > recovery.contents
mv recovery.dump.partial recovery.dump
```

Execute with shell error handling enabled; a failed dump must stop before the
rename. For regular scheduled backups, use the PostgreSQL provider's supported
backup mechanism. Logical dumps are also useful for deliberate major-version
migrations; never point a new PostgreSQL major at an old data directory.

Restore into a separately provisioned empty database owned by the application
role. Preserve the old recovery set and original database until verification.

For bundled Compose PostgreSQL, provision the new installation's secrets, including
its independent `postgres-admin-password`, and start only `postgres` under a new
Compose project name. This creates a fresh volume, the `postgres` administrator
and the restricted `pleey` role. Do not start `upgrade` or serving roles before
restoring the dump. Keep the original project and its volume stopped and intact.

```sh
docker compose --project-name restored-pleey \
  --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml up -d --wait postgres
docker compose --project-name restored-pleey \
  --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml exec -T postgres \
  pg_restore --exit-on-error --single-transaction --no-owner --role=pleey \
  -U postgres -d pleey < recovery.dump
```

Use the same new project name for subsequent commands. Restore application
objects, not the source cluster's administrator roles or grants. An installation
whose application role was the original PostgreSQL bootstrap superuser requires
this fresh-cluster procedure before sharing its server with Temporal. PostgreSQL
does not permit removing superuser status from that bootstrap role.

```sh
kubectl -n pleey exec -i NEW_PRIMARY -c postgres -- \
  pg_restore --exit-on-error --no-owner --role=pleey -d RESTORED_DATABASE < recovery.dump
```

Compare users, participants, parties, immutable content, scores, asset references,
native `drizzle.__drizzle_migrations` history and the installation data-ready marker.
Include `import_submissions`, `media_processing_submissions`,
`media_storage_migrations`, `upgrade_party_contexts`, `staged_files` and native
pg-boss state. For every
unfinished submission, restore its immutable input object with the recorded
size/checksum. Ready assets, played references and filesystem directory metadata
belong to the same recovery set. With SeaweedFS, preserve filer metadata as well
as volume data; restoring only the volume files is insufficient.

Before enabling consumers, reconcile missing or damaged references against the
recovery set. Do not mark missing input as successfully processed or delete its
receipt. Keep the installation in maintenance until the matching input/output
files are restored. Terminal input that was already released before the backup
does not need to be recreated. Ordinary workers reconcile missing native delivery
from durable unfinished receipts after startup.

Restore the matching private objects and credentials, then point the matching
upgrade image at the restored database. Keep all serving roles and public
traffic stopped and run `node dist/main.js restore` in that image before activation.
This command verifies/migrates the schema, invalidates restored native sessions,
one-time proofs and connection/worker ownership, terminalizes unfinished identity
transfers while preserving their committed effects, and schedules guest cleanup.
Accounts, participants, played content, scores, receipts and accepted jobs remain.
Users must sign in again; restored guests cannot recover their former credentials.
Rerun after a failure while still in maintenance. Ordinary `deploy` and restart
preserve valid sessions and do not perform disaster invalidation.
Legacy data conversion finishes before retired columns are removed. Runtime
initialization and restore invalidation then run against the complete release
schema, before the data-ready marker permits serving traffic.

For Compose, with the restored database in `installation.env`:

```sh
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml run --rm upgrade node dist/main.js restore
```

For Kubernetes, run a separate one-off Job using the release's upgrade image,
the restored database Secret, CA bundle and the upgrade task's restricted
security settings, with command `["node", "dist/main.js", "restore"]`. Wait for
completion before enabling serving roles. Use the same namespace and database
network-policy labels as the release upgrade Job; do not modify an existing
Job's immutable command.

Update the serving roles' `DATABASE_URL`, advance `backend.config.secretRevision`,
and deploy the matching release images.
Verify migration completion, readiness and real login/game/media journeys before
reopening traffic. Application rollback alone never rolls the database back.

## Distributed recovery set

Distributed installations also retain Temporal's persistence and visibility
databases. Stop fleet control, coordination consumers and Temporal itself, in
addition to the application writers above, before taking a coordinated logical
backup. Use the same verified-dump procedure for all three databases and preserve
the corresponding private objects. For externally managed Temporal, follow its
provider's recovery procedure and coordinate the recovery point with Pleey.

Restore the engine databases under their original names on a fresh PostgreSQL
server. Temporal's native schema-version metadata includes the database name.
Provision restricted roles and empty databases first; restore objects with
`--no-owner --no-acl --role=OWNER` using the intended owner of each database.
Preserve the engine cluster identity, history-shard configuration, namespace,
deployment names and required executable worker versions from the recovery set.
In Compose, `PLEEY_TEMPORAL_DEPLOYMENT_NAME` preserves the old deployment/task
queue identity when the new installation uses a different project name.

Rebuild ephemeral discovery and routes: use an empty installation-scoped Valkey
store and a fresh Compose `realtime-routes` volume. Kubernetes recreates routes
owned by the replacement Pods. Old worker addresses are not recovery data.

Run the matching upgrade image's `restore` command against Pleey's restored
database while serving roles remain stopped. It rotates the authority epoch and
invalidates old worker ownership, transfers and sessions. Then run the matching
native Temporal schema tasks and start the engine. Require a successful query of
the retained reconciliation Schedule before enabling Pleey's consumers. For the
bundled Compose service, use the configured deployment name in this command:

```sh
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml -f docker/compose/production.distributed.yaml \
  run --rm --no-deps --entrypoint sh temporal-namespace /pleey/cli.sh \
  --command-timeout 10s schedule describe \
  --schedule-id pleey-DEPLOYMENT_NAME-reconcile-v1
```

Allow bounded retries while native membership converges; the qualification
procedure permits up to three minutes. A listening frontend socket or a namespace
lookup alone does not establish that the engine can dispatch work. If the Schedule
query still fails, inspect the native membership, matching and database logs and
keep serving roles stopped. Preserve native engine records and finalizers.

Start the matching release through the normal distributed startup procedure.
Verify that an unfinished old-epoch workflow cannot change current ownership,
committed answer receipts remain unchanged, recovered parties pause for their
host, and old sessions cannot reattach. Reconcile accepted imports/media against
their matching files as described above before reopening public traffic.

## Retained Kubernetes data

For a distributed installation, remove coordination workers while their Temporal
service is still reachable. A single `helm uninstall` can stop the bundled server
before native worker finalizers finish. Use this ordered maintenance procedure;
routine autoscaling still uses the automatic lifecycle integration.

1. Stop deployment automation and autoscaling for the affected release. Close
   new admissions and let its current parties finish. Keep realtime, coordination,
   the start-delivery pool and fleet control running until accepted operations
   settle. Do not terminate workflows to make removal appear complete.
2. Stop frontend/HTTP workloads. Reduce the realtime CloneSet to zero and wait
   for native drain gates to finish. Stop ordinary-worker pools after their
   accepted work has settled.
3. Pause the installation's reconciliation Schedule through the native Temporal
   CLI. Its ID is `pleey-<TEMPORAL_DEPLOYMENT_NAME>-reconcile-v1`. Verify that no
   workflows remain running on `<TEMPORAL_DEPLOYMENT_NAME>-coordination-v1`.
   Keep the server and fleet controller available during this check.
4. Delete the release-owned `WorkerDeployment`, wait for native finalizers, then
   delete its `Connection`. Stop fleet control and remove the Helm release only
   after these deletions succeed. Never clear finalizers to bypass an unavailable
   Temporal service.

For release `pleey` in namespace `pleey`, with the Temporal CLI configured for
the installation's address, namespace and authentication:

```sh
temporal schedule pause --schedule-id 'pleey-pleey/pleey-coordination-reconcile-v1'
temporal workflow list --query 'ExecutionStatus = "Running" AND TaskQueue = "pleey/pleey-coordination-coordination-v1"'
```

After the workflow list is empty, with shell error handling enabled:

```sh
kubectl -n pleey delete workerdeployment/pleey-coordination \
  --ignore-not-found --wait=true --timeout=7m
kubectl -n pleey delete connection/pleey-coordination \
  --ignore-not-found --wait=true --timeout=90s
kubectl -n pleey scale deployment/pleey-backend-fleet-control --replicas=0
helm uninstall pleey -n pleey --wait --timeout=3m
```

Native poller history can delay deletion after all worker Pods have stopped. If
the wait times out, inspect the controller and Temporal state, leave the server
running and retry the same deletion. The application stores and shared cluster
controllers must remain available until removal is verified.

The bundled PostgreSQL Cluster and SeaweedFS data PVCs are retained when the
application release is removed. Externally provisioned Secrets and shared
controllers/CRDs/Gateway also remain independently owned. Record their names,
UIDs and Helm ownership before removal. Reinstall with the same release name,
namespace, storage settings and Secret references to reconnect the data.
Changing those identities creates a different installation; it is not recovery.

Reinstall with the retained configuration and matching images, wait for the
native coordination version to become ready, then explicitly resume the Schedule:

```sh
temporal schedule unpause --schedule-id 'pleey-pleey/pleey-coordination-reconcile-v1'
```

Fleet startup preserves an intentional Schedule pause. Verify reachable worker
routes, application readiness and normal operations before reopening traffic or
restoring autoscaling/deployment automation. Reinstallation against intact data
does not rotate the authority epoch or revoke sessions; disaster restoration uses
the separate `restore` procedure above.

Deletion of the namespace, retained Cluster/PVCs, or provider data is a separate
destructive action. `helm uninstall` is not a substitute for a backup.
