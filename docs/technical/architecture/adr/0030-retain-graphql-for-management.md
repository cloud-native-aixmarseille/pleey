# ADR 0030: Retain GraphQL for management

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) retained management GraphQL at the runtime cutover. [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633) added durable processing and status queries.

## Context

Pleey already uses GraphQL for authenticated management. Replacing transport does not improve domain ownership by itself. Durable imports and media processing need explicit acceptance, status and publication semantics across worker restarts.

## Decision

### Management boundary

Retain Nest GraphQL/Apollo, generated schema/operations and Apollo Client. Keep Nest ValidationPipe with class-validator/class-transformer. Resolvers call application use cases; domain/application contracts remain framework-free. Apply [ADR 0039's NodeAdapter-first/Fastify-fallback qualification](./0039-separate-management-and-game-runtimes-in-one-workspace.md#http-adapter).

Use Apollo's initial no-cache policy with explicit refresh after successful mutations/publication. Forms own drafts, identity owns sessions and the realtime runtime owns live game state. Isolate views and requests by identity generation and resource/filter scope; cancel where possible, clear private state and ignore stale responses after identity changes. No-cache alone is not isolation. Do not automatically replay ambiguous non-idempotent management mutations; reconcile authoritative results and obtain an explicit retry choice where needed.

Preserve [ADR 0011 pagination](./0011-standardize-list-query-pagination.md): bounded queries, deterministic ordering, authorization before counts and consistent count/row transactions. Full-sequence editors traverse bounded pages and expose incomplete traversal. Registered account filters apply before pagination; results retain detached participants without requiring a surviving auth-user join.

### Durable media and imports

Use the Phase 02 pg-boss foundation for media/import execution, independently of Temporal. Authorize submission and status/result access; job identifiers confer no permission. Recheck current authority when publishing. Expose generated GraphQL operations with queued, processing, succeeded and failed states. Return acceptance with stable submission/job identity only after durable input and database work are recorded. The browser recovers status after reload and shows localized progress/failure.

Use two explicit business records, validated in P03-N on 2026-12-01: `ImportSubmission` for a requested content import and `MediaProcessingSubmission` for requested media processing. Both retain stable request identity, authorized scope, input/result references and the approved `queued`, `processing`, `succeeded`, `failed` status vocabulary. Keep these records independent of native queue-row retention so authorized status and committed results remain reconcilable. pg-boss owns execution, retry scheduling and queue metadata; do not copy those mechanisms into the records or introduce a generic workflow aggregate. Reuse shared status/error conventions while preserving each operation's distinct validation and publication rules.

Imports support the existing CSV, JSON, Markdown and plain-text formats. Use the configured [OpenDAL storage boundary](./0037-separate-product-capabilities-from-deployment-profiles.md#storage-interface-and-delivery) for private durable source input, independently of media. Media or imports require storage; both disabled remove that requirement. Larger binary/multi-resource archives need separate scope review.

Complete and verify the private upload before atomically recording its immutable reference, authorized scope, status and pg-boss work. Storage writes and database acceptance are separate operations: reconcile lost responses/retries and clean abandoned uploads without deleting referenced unfinished work. Retain inputs against overwrite for accepted work/retries. Include pending input in coordinated database/storage recovery.

Use client-generated submission identity with a durable server receipt for both import and media processing, validated in P03-R on 2026-12-01. An uncertain retry reuses the original identity and reconciles that submission; an explicit new request gets a new identity even when the file is identical. Bind acceptance to the authorized scope and immutable semantic input, reject reuse with different input, and check current access before returning an existing receipt or result. Commit submission acceptance and native pg-boss work together, then publish the terminal result with its guarded receipt. Native job IDs or content hashes alone do not replace this request identity. A canceled browser request is not cancellation or failure of accepted processing.

Keep provider SDK, OpenDAL, Drizzle and pg-boss types in infrastructure. Import-input ports must not depend on processed-media types. Bound upload streaming, input/item sizes, parsing and worker concurrency. Store diagnostics without exposing private input; define finite staging retention after completion.

### Atomic publication

Publish each imported quiz or prediction all-or-nothing:

1. Parse and validate the complete bounded input outside the transaction. Invalid items fail the import with useful location feedback; no silent skipping.
2. In one short authorized Drizzle transaction, publish the full resource/items, submission/result receipt and successful application-job status.
3. Reuse the durable receipt after a lost response or worker crash. Queue redelivery cannot create a second resource.
4. Retry transient failures only. Corrected input is a new submission; an intentional identical reimport may also be new, so content hashes alone are not submission identity.

### Authored values

| Field    | New writes                                                                      | Existing authored-data migration                                               |
| -------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Duration | Explicit `null` means untimed; timed values are integers of at least 5 seconds. | Convert non-positive values to `null`, preserving effective untimed behavior.  |
| Points   | Non-negative integer.                                                           | Convert negative authored values to zero, preserving effective award behavior. |

Omitted optional import fields retain existing defaults. Explicit null duration is untimed; null points, malformed numbers and numeric prefixes are invalid. Apply the same domain/application rules to edits and imports. Audit other invalid existing values, including positive durations below five seconds, and resolve them explicitly instead of inventing normalization.

Update schema, generated contracts, editors, importers, current gameplay consumers and guides together. Preserve historical answers/scores and active-party timing; authoring normalization does not recalculate played games.

#### Implementation correction, 2026-12-05

The Phase 03 source audit found that the merged Phase 02 code still accepted non-positive authored durations and negative points; the migration described above had not shipped. Phase 03 implements this already accepted rule consistently in authoring, imports and consumers, with migration `0010_authored_content_values.sql`. It converts non-positive authored durations to null and negative authored points to zero. Values from one to four seconds stop the migration for explicit correction. Existing played-content snapshots, answers and stored scores are preserved. This closes an implementation gap rather than selecting new scoring behavior.

### Authorization and retained history

Enforce [ADR 0032's game deletion, source-edit and atomic project-relocation policies](./0032-persist-game-commands-and-fence-runtime-ownership.md#content-and-deletion) in every authoring entrypoint. Better Auth owns authentication fields; management mutations own only application fields. Preserve cookie/Origin/CSRF protections for GraphQL mutations and multipart uploads, stable public error codes and safe correlation without raw errors or secrets.

Preserve durable results, history and personal progression. New leaderboard downloads and detailed party reports are deferred to [issue #586](https://github.com/cloud-native-aixmarseille/pleey/issues/586) and a dedicated ADR.

## Consequences and implementation gates

Retaining GraphQL avoids a second management contract and generated client migration. Durable work adds status, storage and replay-safe publication, while all-or-nothing imports reject an entire resource when one item is invalid.

Phase 02 delivers the selected HTTP adapter, retained management contracts, authored-value migration and deletion/relocation rules on both databases as part of the coordinated core cutover. Phase 03 adds generated job contracts, job UI, storage integration and complete durable publication. Exercise upload/commit/publication crash boundaries, lost acknowledgements, authorization loss, cleanup and restore. Verify imports with media disabled, both features disabled without storage, bounded worker contention and current gameplay preservation. Update user-guide sources, translations and generated artifacts with changed journeys.
