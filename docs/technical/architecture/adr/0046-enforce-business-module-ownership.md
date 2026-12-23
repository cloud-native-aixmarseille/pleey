# ADR 0046: Enforce business module ownership

- Status: Accepted
- Proposed date: 2026-12-07
- Accepted date: 2026-12-07
- Owner direction: Correct cross-module business rules across the codebase and enforce the boundary in instructions and lint, requested on 2026-12-07.
- Implementation: [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633) established module-owned mutations and added the business module ownership guard.
- Refines: [ADR 0042](./0042-review-backend-feature-and-runtime-boundaries.md) and [ADR 0045](./0045-enforce-business-rule-ownership.md).

## Context

Layer correctness is independent of business ownership. Media policies currently
interpret questions and themes, while its database adapter updates their records.
Identity cleanup writes party participation and workspace removal relocates games.
Putting those decisions in a domain folder does not give that module ownership.

## Decision

Each business module owns its invariants, state transitions and writes. Other
modules consume explicit operations and immutable facts. Shared browser contracts
are not a place to hide cross-module policies. Runtime composition connects owners;
it does not implement their rules.

Media owns encoding, submissions, assets, delivery and retention. Games owns question
attachment, replacement and accepted question media; themes owns theme asset
permissions, publication and accepted theme media. They provide plain encoding
requirements and opaque publication targets to media. Media must not inspect a
question, quiz, theme or party discriminator, policy or table. Asset-reference
queries are supplied by their owners so retention has no consumer-specific logic.

Keep one native transaction for related receipts, publication, file leases and job
acceptance. Narrow public persistence contracts may participate in that transaction
only from infrastructure and composition. Their implementations live with the
module whose tables they change. Domain/application contracts never contain a
Drizzle transaction or SQL expression. Locks and access checks remain inside the
transaction; replacing them with preflight calls is not sufficient.

Apply the same ownership rule to identity retirement and transfer, account
eligibility, import/workspace access, project/game relocation, played-content
translation, browser feature modules and upgrade code.
Cross-module read models may join immutable facts efficiently, but cannot infer or
mutate a peer's business state. Historical conversion stays in `@pleey/upgrade` and
uses the current owners for current rules.

Identity also owns session validity. Consumers obtain an identity-owned snapshot
and evaluate it at the transaction's final authorization time; they cannot query
authentication, retirement or transfer tables to reconstruct eligibility. Preserve
identity-first locks, batch reads and expiry checks after blocking operations.

Games supplies authored-stage counts as well as played-content translation.
Consumers cannot inspect quiz/prediction child tables to reconstruct that count.
The shared party settings policy owns reading-time bounds and normalization for
backend readers and browser choices. Database platform code does not normalize
product settings. Parties produces score and audience projections; realtime
adapters serialize these decisions without recalculating earned points,
excluded-round handling or previous totals.

## Enforcement

Maintain explicit schema ownership and reject foreign-table writes from business,
platform and runtime adapters, including aliased imports and native SQL mutations.
Reject consumer business dependencies
from the reusable media module, including shared-domain imports. Keep existing
package direction, public API and layer checks. Add regression fixtures for the
reported violations, with valid owner implementations as controls.

These checks make structural violations fail CI. They cannot establish the meaning
of every condition. Review must identify the business owner of each decision,
including conditions expressed in SQL or callbacks, rather than treating a passing
linter as proof of responsibility.

## Consequences

Owner adapters add explicit integration contracts where atomic operations cross
modules. Encoding and durable execution remain shared, without a generic workflow
engine or duplicate pipelines. Existing permission, replay, replacement, retention
and concurrency behavior must remain covered by the cheapest sufficient tests.

## Implementation audit, 2026-12-07

| Responsibility                                                                | Owning implementation                                                 |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Question formats, encoding requirements and attachment replacement            | Games policies and native publication adapter                         |
| Theme image requirements, permissions and asset publication                   | Themes policies and native publication adapter                        |
| Account eligibility and identity proof/consent                                | Identity policies and transaction participant                         |
| Workspace publication access, project eligibility and default provisioning    | Workspaces, using identity's account decision                         |
| Import acceptance and atomic game creation                                    | Games, using workspace access decisions                               |
| Party participation changes, captured-asset visibility and history references | Parties policies and native adapters                                  |
| Media execution, receipt state and file retention                             | Media, using registered owner publication/reference adapters          |
| Project removal and game relocation                                           | Workspace decision plus the game owner's native mutation              |
| Browser question media access and submission transport                        | Game adapters; reusable media accepts requirements and opaque targets |

Cross-owner publication, retirement and workspace persistence tests live at runtime
integration boundaries with the real owner adapters. Their permission, replay,
rollback, pending-replacement and history-preservation assertions are retained.
The retention test compiles the maintenance-only runtime with processing consumers
disabled. Each worker pool binds the owner references it needs independently;
cleanup must not depend on the presence of a media-processing consumer.
Small media unit tests cover malformed decoder results and caller-supplied output
limits without running native processing or a database.

Architecture regression fixtures reject foreign writes, consumer table reads from
media, aliased consumer imports and native persistence imports from domain code.
The checks cover backend modules, platform adapters and runtimes. Native SQL and
relational-query examples are included; dynamic semantic indirection still requires
review.

The unpublished Phase 03 submission schema and coordinated browser/HTTP contract
use `target_kind`/`target_id` and `targetKind`/`targetId` respectively. The owner
validates that target under the transaction locks. Published migration history is
unchanged; no compatibility branch is added to serving code.
