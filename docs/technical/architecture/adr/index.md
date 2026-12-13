# ADR Index

Architecture Decision Records are mandatory in this repository.

Every architecture, technology, and design choice must start with an ADR before implementation begins.

## Scope

Create an ADR when a change affects any of the following:

- architecture boundaries or module ownership
- framework or library selection
- data flow or integration patterns
- transport or protocol choices
- persistence, caching, or messaging strategy
- UI system, design system, or interaction model choices with structural impact
- cross-cutting operational concerns such as scalability, observability, security, or deployment model

If a change can alter how the system is structured, operated, or extended, it needs an ADR.

## Rules

1. Start with an ADR, not a free-form proposal.
2. Create the ADR before implementation starts.
3. Use the repository template in [template.md](./template.md).
4. Place ADRs in this directory using `NNNN-kebab-case-title.md`.
5. Start with `Status: Proposed`.
6. For accepted ADRs, set the accepted date from the earliest relevant commit that shows the decision was adopted.
7. Update the same ADR as the decision moves to `Accepted`, `Rejected`, or `Superseded`.
8. Link implementation work and follow-up changes back to the ADR.

## Workflow

1. Copy the template.
2. Capture the context, drivers, considered options, and decision.
3. Review the ADR before or alongside implementation review.
4. Only implement once the ADR direction is agreed.
5. For retrospective accepted ADRs, derive the accepted date from commit history.
6. Update the ADR status and consequences when the decision changes.

## Registry

Modernization ADRs 0028-0039 are owner-validated and remain formally Proposed pending repository adoption. ADR 0040 records the approved revised delivery sequence; owner validation of all six detailed phase plans completed on 2026-12-01. See the [implementation plan](../../plans/0027-0036-architecture-modernization/index.md) for phase files and validation status. Phases 01 and 02 merged in [PR #616](https://github.com/cloud-native-aixmarseille/pleey/pull/616) and [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623); Phase 03 implementation and qualification are tracked in [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633). Phases 04-06 have not started.

ADR 0041 records the subsequently requested Helm chart rebuild and its verified audit. P01-H/V/C/S/L/Q were validated on 2026-12-01, completing Phase 01 design review. The selected verification pipeline follows shared lint, native Helm/chart-testing/Kind and helm-docs. Its implementation merged in PR #616.

- 0001: [Adopt the current application stack](./0001-adopt-the-current-application-stack.md) - Accepted - 2026-08-15
- 0002: [Use Clean Architecture with strict boundaries](./0002-use-clean-architecture-with-strict-boundaries.md) - Accepted - 2026-08-15
- 0003: [Use an internal design system on top of Mantine](./0003-use-an-internal-design-system-on-top-of-mantine.md) - Accepted - 2026-08-15
- 0004: [Use GraphQL for the primary API and Socket.IO for realtime](./0004-use-graphql-for-primary-api-and-socketio-for-realtime.md) - Accepted - 2026-08-15
- 0005: [Adopt the current test strategy](./0005-adopt-the-current-test-strategy.md) - Accepted - 2026-08-15
- 0007: [Move play session settings to party-owned defaults](./0007-move-play-session-settings-to-party-owned-defaults.md) - Proposed - 2026-09-02
- 0008: [Upgrade the backend to NestJS 12](./0008-upgrade-the-backend-to-nestjs-12.md) - Accepted - 2026-08-28
- 0009: [Redesign account identity, recovery, sessions, and delivery](./0009-harden-identity-recovery-and-sessions.md) - Proposed - 2026-09-09
- 0011: [Standardize list query pagination](./0011-standardize-list-query-pagination.md) - Proposed - 2026-09-10
- 0012: [Manage event themes as data-driven token themes with a preview-led Theme Studio](./0012-manage-themes-as-data-driven-token-themes.md) - Accepted - 2026-10-11
- 0013: [Share GraphQL upload stream reading](./0013-share-graphql-upload-stream-reading.md) - Proposed - 2026-10-12
- 0014: [Unify resource-scoped permissions across backend and frontend](./0014-unify-resource-scoped-permissions.md) - Accepted - 2026-10-12
- 0015: [Use Chokidar 5 for translation watching](./0015-use-chokidar-5-for-translation-watching.md) - Proposed - 2026-10-12
- 0016: [Accept localized true/false import values](./0016-accept-localized-true-false-import-values.md) - Proposed - 2026-10-15
- 0017: [Reward correct answers before speed in game scoring](./0017-reward-action-quality-before-speed-in-game-scoring.md) - Accepted - 2026-10-28
- 0018: [Support media on quiz questions](./0018-support-media-on-quiz-questions.md) - Proposed - 2026-09-28
- 0019: [Separate question reading from answering time](./0019-separate-question-reading-from-answering-time.md) - Proposed - 2026-11-04
- 0021: [Preserve true/false answer order](./0021-preserve-true-false-answer-order.md) - Proposed - 2026-11-04
- 0022: [Evaluate a shared frontend/backend library](./0022-evaluate-a-shared-frontend-backend-library.md) - Accepted - 2026-11-18
- 0023: [Optimize CI execution and caching](./0023-optimize-ci-execution-and-caching.md) - Accepted - 2026-11-05
- 0024: [Single-source end user documentation as code](./0024-single-source-end-user-documentation-as-code.md) - Accepted - 2026-11-17
- 0025: [Share business error translations](./0025-share-business-error-translations.md) - Accepted - 2026-11-19
- 0026: [Factorize create and update forms](./0026-factorize-create-and-update-forms.md) - Accepted - 2026-11-20
- 0027: [Make application capabilities optional and toggle features with OpenFeature](./0027-manage-application-capabilities-and-feature-flags.md) - Rejected - 2026-11-27 - Not adopted; superseded by ADR 0037
- 0028: [Unify authentication with Better Auth](./0028-unify-authentication-with-better-auth.md) - Proposed - 2026-11-23 - Owner-validated
- 0029: [Retain guest identities independently of party history](./0029-retain-guest-identities-independently-of-party-history.md) - Proposed - 2026-11-23 - Owner-validated
- 0030: [Retain GraphQL for management](./0030-retain-graphql-for-management.md) - Proposed - 2026-11-23 - Owner-validated
- 0031: [Use Colyseus for authoritative gameplay](./0031-use-colyseus-for-authoritative-gameplay.md) - Proposed - 2026-11-23 - Owner-validated
- 0032: [Persist game commands and fence runtime ownership](./0032-persist-game-commands-and-fence-runtime-ownership.md) - Proposed - 2026-11-23 - Owner-validated
- 0033: [Coordinate browser recovery with XState](./0033-coordinate-browser-recovery-with-xstate.md) - Proposed - 2026-11-23 - Owner-validated
- 0034: [Release complete self-hosted production versions](./0034-release-complete-self-hosted-production-versions.md) - Proposed - 2026-11-23 - Owner-validated
- 0035: [Operate game workers with safe drain and recovery](./0035-operate-game-workers-with-safe-drain-and-recovery.md) - Proposed - 2026-11-23 - Owner-validated
- 0036: [Keep online gameplay lightweight and installation optional](./0036-add-an-installable-pwa-with-conservative-updates.md) - Proposed - 2026-11-23 - Owner-validated
- 0037: [Configure optional product capabilities without deployment profiles](./0037-separate-product-capabilities-from-deployment-profiles.md) - Proposed - 2026-11-25 - Owner-validated
- 0038: [Support PostgreSQL and PGlite with Drizzle and pg-boss](./0038-assess-embedded-and-server-database-backends.md) - Proposed - 2026-11-26 - Owner-validated; persistent PGlite production choice superseded by ADR 0043
- 0039: [Use one backend codebase with independently deployable entrypoints](./0039-separate-management-and-game-runtimes-in-one-workspace.md) - Proposed - 2026-11-23 - Owner-validated
- 0040: [Sequence complete modernization cutovers](./0040-sequence-complete-modernization-cutovers.md) - Proposed - 2026-11-30 - Phase boundaries and all detailed phase selections owner-validated
- 0041: [Rebuild Helm delivery with explicit ownership and tested contracts](./0041-rebuild-helm-delivery-with-explicit-ownership.md) - Proposed - 2026-12-01 - Owner-validated; implementation in PR #616, awaiting merge
- 0042: [Review backend feature and runtime boundaries](./0042-review-backend-feature-and-runtime-boundaries.md) - Proposed - 2026-12-02 - All B01-B17 owner validated, including Nest injection decorators and backend primitives; Phase 01 structure implemented in PR #616, qualification/adoption tracked there
- 0043: [Require PostgreSQL for production persistence](./0043-require-postgresql-for-production-persistence.md) - Proposed - 2026-12-03 - Owner-validated; Phase 02 implementation in progress
- 0044: [Isolate release migrations from serving code](./0044-isolate-release-migrations-from-serving-code.md) - Proposed - 2026-12-05 - P03-M owner-validated: standalone `@pleey/upgrade`, dedicated image and upgrade activation contract; implementation in PR #633
- 0045: [Enforce business rule ownership](./0045-enforce-business-rule-ownership.md) - Proposed - 2026-12-06 - Owner-directed responsibility audit and enforcement
- 0046: [Enforce business module ownership](./0046-enforce-business-module-ownership.md) - Proposed - 2026-12-07 - Owner-directed module boundaries and mutation ownership
