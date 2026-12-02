# Maintenance and recovery

Keep the release manifest, tested configuration, secrets, database backup and
matching object-storage backup as one recovery set. Protect backups as user
data. Test restoration into an isolated installation before relying on them.

## Migration failure

The migration image runs native Prisma `migrate deploy`. HTTP startup waits for
the exact committed migration names and checksums bundled with that image.
It does not start against an incomplete or incompatible schema. A failed Job
does not authorize bypassing the gate or marking an unverified migration applied.

Inspect the migration logs and database state. Repair or roll back the failed
database changes first. Then run the same migration image with native `resolve
--rolled-back <migration>` or `resolve --applied <migration>` only when that
description matches the verified database state. Run `deploy` again. Native
Prisma history and advisory locking own serialization; application replicas
never apply migrations themselves.

For Compose, override the complete command explicitly:

```sh
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml run --rm backend-migrate \
  node dist/main.js resolve --rolled-back MIGRATION_NAME
```

On Kubernetes, create a one-off Job from the same migration image with the same
Secret and CA references. After native resolution, delete the failed
release migration Job and rerun the documented Helm upgrade so its deterministic
identity is recreated. Do not edit an immutable Job's container command in place.

## Backup and restore

Enter maintenance and stop writes before a coordinated database/media backup.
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

Compare users, parties, scores, asset references and `_prisma_migrations` history.
Restore the matching private objects and credentials, update `DATABASE_URL`,
advance `backend.config.secretRevision`, and deploy the matching release images.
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
