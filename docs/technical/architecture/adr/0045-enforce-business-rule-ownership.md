# ADR 0045: Enforce business rule ownership

- Status: Accepted
- Proposed date: 2026-12-06
- Accepted date: 2026-12-07
- Owner direction: Enforce the prohibition on business behavior in infrastructure and correct the codebase, requested on 2026-12-06.
- Implementation: [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633) moved business decisions to their owners and added the business rule ownership guard.
- Refines: [ADR 0002](./0002-use-clean-architecture-with-strict-boundaries.md), [ADR 0042](./0042-review-backend-feature-and-runtime-boundaries.md) and [ADR 0044](./0044-isolate-release-migrations-from-serving-code.md).

## Context

Correct import directions alone do not ensure correct responsibility. Several
adapters still decide admission, controller ownership, identity changes,
retention or content constraints while also executing database or SDK calls.
Moving a check outside its transaction would introduce a race rather than
correct this boundary.

## Decision

Domain policies own product decisions and return plain decisions or effects.
Application use cases own orchestration through ports. Infrastructure reads
facts, maps native representations, calls the owning policy and applies its
decision. The same rule applies to release upgrades and browser adapters.

Keep the approved explicit atomic persistence operations. Read fresh facts,
evaluate policies and write effects inside the same native transaction when
concurrency matters. No ORM transaction, SDK object or SQL expression may
enter a policy's contract. Batch operations keep their batched reads and writes.

Technical validation, resource limits, serialization, native failure translation,
optimistic concurrency and database constraints remain adapter concerns.
Product permissions, transitions, scoring, retention durations, accepted
content and retry eligibility do not become technical concerns merely because
they are implemented in a callback, SQL predicate or an operational error.
Queries may implement a domain-owned selection rule efficiently; document
that policy and test the resulting boundary, including concurrent changes.

Reuse existing policies and application operations. Do not add a generic rules
engine, transaction framework, wrappers around individual conditions or
duplicate business checks in adapters. Native framework workflow wiring may
stay in infrastructure, but product guards and decision functions belong to
the core.

The module ownership refinement in [ADR 0046](./0046-enforce-business-module-ownership.md) additionally assigns rules and mutations to their business context; layer placement alone is insufficient.

## Enforcement and verification

The canonical contributor contract is
[business rule ownership](../../development/index.md#business-rule-ownership).
Backend, frontend, upgrade, test and review instructions reference it.
Architecture lint must reject misplaced policy/use-case declarations and
native database, queue, authentication or transport dependencies in core
code, including resolved imports. These checks complement responsibility
review; no static naming or import rule proves that arbitrary code contains
no business decision.

Test decisions with plain facts at the owning core layer. Reuse adapter
integration tests for locking, native error mapping, atomicity and receipt
replay. Preserve approved behavior and data, including the distinction between
a confirmed rejection and an uncertain infrastructure outcome.

## Consequences

Rules become independently testable and shared by every caller. Adapters keep
their transaction and performance responsibilities. Review must still inspect
the meaning of each decision; passing lint is necessary, not sufficient.

## Implementation audit, 2026-12-07

The owner-directed audit covers backend modules and runtime adapters, browser
adapters and release upgrades. The principal responsibility changes are:

| Area             | Core owner                                                                                                       | Adapter responsibility                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Parties          | Admission, controller, participation, identity-mutation and played-content policies; application answer batching | Locked facts, native password verification, batched writes, receipts and publication |
| Identity         | Authentication mutation/entry, recovery, transfer and retirement policies; session/linking use cases             | Better Auth hooks, native error mapping, atomic revocation and database operations   |
| Media/imports    | Output/retention policies, cleanup use case and shared active-submission criteria                                | Encoding, storage integrity, bounded SQL selection and native queue recovery         |
| Games/workspaces | Entity deletion rules and default-workspace/project-removal decisions                                            | Locked persistence and projection mapping                                            |
| Browser          | Draft retention, linking, connection and command-reconciliation policies                                         | Storage, native actors, connection events and state delivery                         |
| Upgrades         | Current media acceptance policy and dedicated upgrade application operations                                     | Historical representation conversion, SQL and storage verification                   |

Policies receive plain facts and are constructed in composition, including the
native workflow factories. Database transactions and existing bulk persistence
remain in adapters. The scan does not classify missing-row mapping, byte-integrity
checks, optimistic concurrency or native protocol validation as product rules.

New architecture regression fixtures cover misplaced declarations and resolved
native imports, including aliases and type-only imports. Existing behavior and
integration suites cover the moved rules. Added cases address bulk administrator
removal, recovery invalidation, bounded draft retention and current played-media
pinning/cleanup. The media case needs a real database to exercise locked selection,
foreign keys and file leases together; the policy cases use plain facts.

The local affected-suite rerun passed 260 backend/upgrade tests, with 12 opt-in
worker cases skipped, 14 native browser-workflow tests and six frontend
container-composition tests. Upgrade qualification
used private S3 and PostgreSQL and took 12.67 seconds; the complete affected
backend rerun took approximately 72 seconds. Architecture regression fixtures
passed 30 cases in 5.95 seconds. Generated documentation checks passed.

The mixed-load fixture confirmed 600 durable answers from 200 players while
imports, image processing and guest retirement made progress. Measured p95 was
77.58 ms and p99 was 149.32 ms on an Intel Core i7-10750H workstation with 12
logical CPUs and approximately 32 GB RAM, using loopback TCP and a shared
10-connection PostgreSQL pool. This is local single-worker evidence, not WAN
latency or qualification of the Phase 04 distributed profiles. Final-commit CI
remains the release verification source.
