# ADR 0038: Support PostgreSQL and PGlite with Drizzle and pg-boss

- Status: Accepted
- Proposed date: 2026-11-26
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) adopted PostgreSQL, Drizzle and pg-boss. [ADR 0043](./0043-require-postgresql-for-production-persistence.md) supersedes the persistent PGlite selection and default. Production requires PostgreSQL. The original provider choices below are retained as history.

## Context

A small Pleey installation needs durable persistence without a separate database service. Larger installations need independently scaled processes and shared transactional authority. Supporting two unrelated SQL dialects would duplicate persistence and migration behavior.

## Decision

### Provider selection

Require one configured database provider: PostgreSQL server or PGlite. Use the PostgreSQL dialect, one Drizzle application schema and a common reviewed migration set, with qualified provider-specific execution where necessary. Use `pg` for the server and `@electric-sql/pglite` with its native Drizzle integration for embedded storage. Do not introduce SQLite, a second ORM or duplicate domain models.

For a new installation without an explicit database selection, use persistent PGlite. Explicit PostgreSQL configuration takes precedence. Preserve existing PostgreSQL installations on upgrade. Missing configuration for a known installation or a database outage must not silently create a new embedded store or switch providers.

Support the latest stable PostgreSQL major and a qualified current patch per Pleey release. Do not promise simultaneous support for older majors or automatically upgrade the database engine. PGlite's embedded engine, extensions, export tools and destination compatibility require their own tested matrix; the server policy does not prove embedded-version compatibility.

### Runtime topology

| Provider   | Supported runtime boundary                                                                                                                 | Trade-off                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| PGlite     | One backend process combines HTTP, realtime and ordinary jobs around one shared database client and exclusively owned persistent directory | No separate database service; shared resources and restart/maintenance interruption; no independent role scaling or distributed parties |
| PostgreSQL | Qualified colocated or independent HTTP/realtime/ordinary-job roles; distributed coordination when enabled                                 | Additional service and connection budgets; separate role processes support independent replicas and externally managed database HA      |

[ADR 0042 B08](./0042-review-backend-feature-and-runtime-boundaries.md#b08-process-topology-and-startup-composition-validated-2026-12-02), validated on 2026-12-02, makes serving-role selection a deployment/startup setting implemented by common composition. It replaces the dedicated combined application package while retaining PGlite's single process/client ownership. Database selection and process grouping are separate settings whose supported combinations must be qualified and validated before startup.

PGlite may host multiple parties within measured capacity. Keep module/application boundaries unchanged and isolate bounded CPU-heavy media work from its event loop. Increasing job concurrency does not turn one embedded connection into parallel SQL execution. A second process cannot open an actively owned database directory.

Start and stop embedded consumers around the same client lifecycle; stop pg-boss consumers before closing that client. Persist both application and job state. A crash/restart interrupts all combined roles, then reconstructs committed state and eligible work using the same domain policies. The two-realtime-worker development configuration uses PostgreSQL with distributed parties enabled.

### Transactions and ordinary jobs

Use native pg-boss on both providers, including its supported PGlite backend. Reuse its scheduling, claims, retries, expiry and shutdown rather than implementing another queue or polling engine. Ordinary jobs remain pg-boss jobs when Temporal is enabled for distributed coordination.

Answer effects and their receipts commit atomically. Accepted background work and its application intent/status must also be atomic within the selected database transaction. Qualify the actual Drizzle/driver transaction integration on each provider. A native PGlite backend does not by itself prove that a PostgreSQL transaction helper such as `fromDrizzle` works unchanged. Use the supported, tested transaction integration; do not silently split acceptance into independent writes or add a second generic outbox engine.

External SMTP/storage effects cannot be made exactly once by a database transaction. Use current authorization, durable inputs, idempotent publication/effect guards and explicit uncertain outcomes. pg-boss owns its native schema while Drizzle owns application tables, under one coordinated release process.

### Migrations and data contracts

Use [ADR 0034's dedicated migration task](./0034-release-complete-self-hosted-production-versions.md#migration-ownership) for both providers. PGlite requires stopping the backend and transferring exclusive storage access to the task, then back after success. Administrator maintenance commands also require a qualified exclusive-access sequence where they open the database.

Share application contract checks across both adapters. Verify transactions/rollback, nullable uniqueness, identifiers, foreign keys, ordering/case behavior, timestamps, JSON, constraints, errors and any locking assumptions against the actual engines. Expose no provider-specific database types to domain/application code.

Phase 02 supplies fresh installations and the safe Prisma-to-Drizzle cutover for existing data together with Better Auth, pg-boss and durable single-worker gameplay. Phase 03 adds processing and later phases extend supported consumers without rewriting those foundations. Do not keep Prisma as a fallback after the cutover.

### Backup and growth

Provide supported backup/restore and a verified PGlite-to-PostgreSQL transfer before an installation outgrows the embedded topology. Use a controlled write pause, consistent backup and schema-aware export/import. Preserve identifiers, permissions, results, command/operation receipts, storage references, job state and migration history. Verify the destination before promotion, retain the source until verification and do not promise rollback to stale source data after destination writes.

PGlite's `dumpDataDir`/`loadDataDir` restores a compatible PGlite directory; it is not PostgreSQL server interchange. Use official `@electric-sql/pglite-tools` logical export and native PostgreSQL tooling for the qualified transfer path. Check source, export-tool and destination versions explicitly; a dump is not a guarantee of compatibility with an older server.

A planned transfer of current state may preserve valid sessions. Restoring an older recovery point instead applies [ADR 0035's authority invalidation](./0035-operate-game-workers-with-safe-drain-and-recovery.md#backup-and-restoration): restored sessions, seats, one-time proofs and nonterminal transfers cannot regain lost authority. Neither procedure reconstructs guest credentials from history.

## Consequences and implementation gates

The shared dialect limits duplication while supporting a small installation and a growth path. Embedded storage remains a distinct operational topology, with exclusive ownership, resource contention and accepted interruption. It is not an automatic HA substitute for a server.

Qualify persistent filesystem durability, host/process crashes, flush and recovery behavior, native job recovery, migration/storage handoff and actual transfer to PostgreSQL. In-memory examples and isolated SQL benchmarks are insufficient. Measure gameplay under concurrent background work and document embedded capacity; do not infer that PGlite meets the distributed 2,500/2,650-player targets.

Exact package/engine versions, extension availability, transaction adapters and capacity remain release gates. The provider decision is validated; production support depends on completing those gates.

## References

- [PGlite](https://pglite.dev/docs/)
- [PGlite tools](https://pglite.dev/docs/pglite-tools)
- [Drizzle PGlite integration](https://orm.drizzle.team/docs/connect-pglite)
- [pg-boss adapters](https://pgboss.io/api/adapters)
- [PostgreSQL backup](https://www.postgresql.org/docs/current/backup-dump.html)

## Persistent PGlite qualification gap (2026-12-03)

The Phase 02 implementation audit of `@electric-sql/pglite` 0.6.1 found two gaps against this ADR's production contract:

- Native `NodeFS` opens the directory without exclusive process ownership. The upstream [directory-locking proposal](https://github.com/electric-sql/pglite/pull/892) remains open. A PID file with timeout-based reclamation is not an adequate replacement across containers or suspended processes.
- Native startup includes `-F` (`fsync=off`). In an isolated Node 26.14.0 disk-backed probe, a committed insert followed by `CHECKPOINT` called none of Node's `fsync`, `fdatasync`, `fsyncSync` or `fdatasyncSync` functions. Repeating with explicit `fsync=on`, `synchronous_commit=on` and `wal_sync_method=fsync` produced the same result. The shipped Emscripten `NODEFS.stream_ops` has no `fsync` implementation, and `NodeFS` inherits an empty `syncToFs` method. `relaxedDurability: false` therefore does not establish host-crash durability on this filesystem. This probe establishes the missing synchronization path, not an observed power-loss incident.

These findings are based on the installed package and the [upstream PGlite startup implementation](https://github.com/electric-sql/pglite/blob/main/packages/pglite/src/pglite.ts), [filesystem implementation](https://github.com/electric-sql/pglite/blob/main/packages/pglite/src/fs/nodefs.ts) and [filesystem documentation](https://pglite.dev/docs/filesystems). In-memory adapter tests remain useful evidence for SQL compatibility, not production persistence.

The owner approved PostgreSQL for production and deferring persistent PGlite on 2026-12-03. [ADR 0043](./0043-require-postgresql-for-production-persistence.md) records the superseding decision and its implementation scope. These findings do not establish completed PostgreSQL release qualification.
