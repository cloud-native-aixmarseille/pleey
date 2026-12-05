# Six production releases

The owner approved these revised boundaries in [ADR 0040](../../architecture/adr/0040-sequence-complete-modernization-cutovers.md) and completed all six detailed phase reviews on 2026-12-01. Each row is one complete implementation PR, merged only after its acceptance checks. Phase 01 merged in [PR #616](https://github.com/cloud-native-aixmarseille/pleey/pull/616) on 2026-12-03, including the structural revision from [ADR 0042](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md). Phase 02 merged in [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) on 2026-12-05. Phase 03 is implemented in [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633), with final artifact qualification tracked there; Phases 04-06 have not started. Implementation and qualification evidence is tracked in the [plan index](index.md).

| Phase | Implementation plan                                                                | PR outcome                                                                  | Prerequisite                       |
| ----- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------- |
| 01    | [Workspace and production delivery](phase-01-workspace-and-production-delivery.md) | Reproducible installation/release of the current product                    | Architecture documentation adopted |
| 02    | [Core runtime cutover](phase-02-core-runtime-cutover.md)                           | Final persistence, identity, single-worker gameplay and browser foundations | 01 merged                          |
| 03    | [Media, imports and storage](phase-03-media-imports-and-storage.md)                | Durable processing and uniform configured storage                           | 02 merged                          |
| 04    | [Distributed parties and handover](phase-04-distributed-parties-and-handover.md)   | Multi-worker operation with automatic safe movement/recovery                | 03 merged                          |
| 05    | [Autoscaling and operations](phase-05-autoscaling-and-operations.md)               | Ordinary-worker autoscaling and sustained operating evidence                | 04 merged                          |
| 06    | [Optional installation](phase-06-optional-installation.md)                         | Manifest-based installation of the same online app                          | 05 merged                          |

Read the [shared execution contract](index.md#implementation-review-and-execution) before any phase. Each plan is complete for its release and links to canonical ADR contracts instead of copying them.

## Ownership across releases

[ADR 0044](../../architecture/adr/0044-isolate-release-migrations-from-serving-code.md),
validated in P03-M on 2026-12-05, refines the Phase 02 migration ownership below.
Phase 03 separates `@pleey/upgrade` and its dedicated image from the current
database/client model. Later releases extend that one upgrade owner; they do not
reintroduce historical converters or old-format readers in serving packages.

| Foundation                                                                              | Established once                          | Later permitted extension                                                              |
| --------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------- |
| Sibling workspace packages, enforced boundaries, images and release commands            | 01                                        | Add complete role packages/artifacts and required services under the same linter rules |
| Drizzle schema/migration ownership, native identity and ordinary jobs                   | 02                                        | Add capability-specific tables, handlers and metrics                                   |
| Party participants, commands/receipts, ownership fence, Colyseus room and browser actor | 02                                        | Add distributed preparation/transfer and native shared coordination in 04              |
| Capability evaluation and disabled-service composition                                  | 02                                        | Add storage/processing configuration in 03 and distributed dependencies in 04          |
| File/object ports and processing publication                                            | 03                                        | Consume them without provider branches or a replacement storage framework              |
| Handover and fleet lifecycle                                                            | 04                                        | Tune and extend metrics/operations in 05; keep the same safety contract                |
| Online loading and recovery                                                             | 02, extended under distributed load in 04 | Verify the installed context in 06 without another cache/reconnect owner               |

An implementation agent must not create temporary Drizzle versions of custom credentials or Socket.IO gameplay adapters. Migrate retained management/media persistence to the final Drizzle boundary, extract useful rules and replace identity/game integrations directly in Phase 02. Phase 03 preserves those persistence contracts while replacing existing processing/storage behavior.

## Release boundaries

- Phase 01 preserves the current application and its effective dependencies; it does not claim that future optional capabilities already exist.
- Phase 02 delivers a useful minimal installation and complete single-worker behavior on PostgreSQL. [ADR 0043](../../architecture/adr/0043-require-postgresql-for-production-persistence.md) defers persistent PGlite. Distributed mode arrives in Phase 04.
- Phase 03 delivers every supported storage family and both processing journeys, including disabled-service operation, in the same PR.
- Phase 04 proves both distributed load/recovery profiles, actual Compose/Helm lifecycle and optional realtime/coordination autoscaling before offering distributed parties.
- Phase 05 adds ordinary-job demand scaling and sustained qualification; it cannot repair knowingly deferred correctness.
- Phase 06 adds optional installation; ordinary browser/mobile and poor-network gameplay already work.

The [review tables in each plan](index.md#phase-validation) record the approved selections separately from implementation evidence still to collect. No test ID, checkbox or planned command is a claim that a check has run.
