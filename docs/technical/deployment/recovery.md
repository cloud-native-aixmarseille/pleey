# Maintenance and recovery

Keep the release manifest, tested configuration, secrets, database backup and
matching object-storage backup as one recovery set. Protect backups as user
data. Test restoration into an isolated installation before relying on them.

## Upgrade failure

The `upgrade` image runs reviewed SQL through native Drizzle, converts retained
identity and media data, and initializes pg-boss queues. Serving roles verify the exact native
migration journal and the committed data-ready marker before accepting work.
A PostgreSQL advisory lock serializes deployment. Application replicas never
apply migrations themselves.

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

## Retained Kubernetes data

The bundled PostgreSQL Cluster and SeaweedFS data PVCs are retained when the
application release is removed. Externally provisioned Secrets and shared
controllers/CRDs/Gateway also remain independently owned. Record their names,
UIDs and Helm ownership before removal. Reinstall with the same release name,
namespace, storage settings and Secret references to reconnect the data.
Changing those identities creates a different installation; it is not recovery.

Deletion of the namespace, retained Cluster/PVCs, or provider data is a separate
destructive action. `helm uninstall` is not a substitute for a backup.
