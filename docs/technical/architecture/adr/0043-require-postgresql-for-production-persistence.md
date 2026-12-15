# ADR 0043: Require PostgreSQL for production persistence

- Status: Accepted
- Proposed date: 2026-12-03
- Accepted date: 2026-12-05
- Owner validation: Validated on 2026-12-03.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) requires PostgreSQL for production. Persistent PGlite remains deferred.
- Supersedes: The persistent PGlite production selection and default in [ADR 0038](./0038-assess-embedded-and-server-database-backends.md), including dependent embedded deployment and release gates.

## Context

[ADR 0038's implementation audit](./0038-assess-embedded-and-server-database-backends.md#persistent-pglite-qualification-gap-2026-12-03) found that the selected PGlite filesystem does not supply exclusive directory ownership or a qualified OS synchronization path. In-memory SQL compatibility does not establish durability of acknowledged game answers or accepted background work after host failure.

Implementing a filesystem, lock reclamation protocol or database fork in Pleey would make the application responsible for guarantees that belong to its database provider.

## Decision

[ADR 0044](./0044-isolate-release-migrations-from-serving-code.md), validated
on 2026-12-05, assigns release migration/history and conversions to the
standalone `@pleey/upgrade` package. This refines their package/artifact
ownership while preserving this ADR's PostgreSQL requirement and native
provenance, retry, restore and readiness guarantees.

Use PostgreSQL server for all Phase 02 production installations, including small installations. Compose and Helm may provide a bundled PostgreSQL service or reference an external PostgreSQL service. Preserve the approved latest-stable server support policy, Drizzle schema and transactions, native pg-boss, and explicit migration/readiness contract.

Defer persistent PGlite support until exclusive ownership, crash durability, recovery and transfer to PostgreSQL have been qualified. There is no production embedded-provider setting or automatic fallback. Missing configuration and database outages remain explicit failures. Do not retain an unfinished persistent-PGlite runtime or custom filesystem workaround.

PGlite may remain a development dependency for isolated in-memory test fixtures. Such fixtures are not a supported installation mode or evidence of PostgreSQL concurrency, deployment or crash safety. Qualify those boundaries against PostgreSQL. Production image entrypoints must not import test-only database or job factories.

Retain the approved runtime-role composition independently of storage selection. A bundled backend process may share one PostgreSQL pool across its roles; separately deployed roles own bounded pools. One realtime process remains the Phase 02 limit. Capability switches still remove their optional services; PostgreSQL is the minimum persistence dependency.

## Consequences

Small installations need one database service and its persistent volume. They gain the same production persistence and recovery path as larger installations. No Temporal, Valkey, SMTP or object-storage requirement follows from this decision alone.

Phase 02 must qualify fresh installation, checked upgrade, rerun safety, backup/restore, job durability and failure recovery on PostgreSQL. Persistent PGlite installation, exclusive-directory handoff and embedded-to-server transfer are deferred requirements, not waived or completed tests. Later phase plans use PostgreSQL until a separately validated decision restores another production provider.

Keep the original provider decision and its evidence in ADR 0038, with a supersession link. Update current plans and installation guidance to describe only the supported production path.

## Migration and restore qualification (2026-12-03)

The Phase 02 Kind rehearsal passed fresh installation, schema-hash rejection and
explicit retry, logical backup/restore, old-proof invalidation, and uninstall/
reinstall with retained PostgreSQL data and external Secrets. Restoring to a
separate database preserved user, party, score and Drizzle-history fingerprints;
the explicit restore command changed the installation epoch and removed native
session/verification proofs before serving resumed.

The previous-chart rehearsal used merged Phase 01 commit
`9a65767327920b18d1c530fb2de946ba67c2312c`, its six checked historical migrations
and synthetic existing accounts/guests/parties/results. The new chart retained
the previous cluster and volume identities while importing a logical backup to
its target database. Native migration preserved identifiers, scores and SQL
provenance, established two native accounts and two retained participants, and
left the protected party private with a host password reset required. No prior
session survived. This is synthetic rehearsal evidence, not an upgrade of a
real installation or qualification of persistent PGlite.
