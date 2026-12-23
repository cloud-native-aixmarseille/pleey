---
name: "Pleey Release Upgrade Rules"
description: "Use when implementing release conversions or packaging the standalone upgrade executable."
applyTo: "application/upgrade/**,docker/images/upgrade/**"
---

# Pleey release upgrade rules

Apply [business rule ownership](../../../docs/technical/development/index.md#business-rule-ownership)
inside this package too. Historical conversion does not exempt adapters from
core-owned preservation, eligibility and completion decisions.

Apply [business module ownership](../../../docs/technical/development/index.md#business-module-ownership)
as well. Historical code owns conversion rules; current business owners supply
their current policies and operations.

Read [ADR 0044](../../../docs/technical/architecture/adr/0044-isolate-release-migrations-from-serving-code.md)
and the [release upgrade coding boundary](../../../docs/technical/development/index.md#release-upgrade-code)
before editing. They define package ownership, Clean Architecture dependencies,
supported source states, data preservation, activation and the single replacement
artifact. Follow the [Phase 03 plan](../../../docs/technical/plans/0027-0036-architecture-modernization/phase-03-media-imports-and-storage.md#4-finish-cleanup-migration-and-operations)
for the initial extraction and required qualification.

Keep application orchestration in `application/upgrade/` and image assembly in
`docker/images/upgrade/`. Include this independent package in workspace,
architecture, test and release discovery; backend-only globs do not cover it.
Use the shared [Vitest conventions](../testing/unit-tests.instructions.md) for
its tests. Do not claim a new package boundary is enforced until the actual
dependency graph and packaged image checks pass.
