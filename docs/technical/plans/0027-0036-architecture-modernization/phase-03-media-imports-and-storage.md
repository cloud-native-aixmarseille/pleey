# Phase 03: Durable media, imports and storage

- Plan status: P03-N/S/Q/R owner validated on 2026-12-01; implementation not started.
- Structural refinement: [ADR 0042 B15](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md#b15-runtime-specific-adapter-ownership-validated-2026-12-02), validated on 2026-12-02, assigns processing adapters to the worker runtime and keeps rules/ports in their business modules.
- Approved scope: [ADR 0040](../../architecture/adr/0040-sequence-complete-modernization-cutovers.md).
- Prerequisite: [Phase 02](phase-02-core-runtime-cutover.md) merged and deployable.
- Proposed PR: `feat(processing): deliver durable media and imports`.
- Next release: [Phase 04](phase-04-distributed-parties-and-handover.md).

Read the [shared execution contract](index.md#implementation-review-and-execution). This release replaces synchronous processing and provider-specific delivery while consuming the final identity, Drizzle, capability and pg-boss foundations. It must work without distributed parties or Temporal.

## Owner validation

Inherited choices: GraphQL/Apollo and atomic import publication from [ADR 0030](../../architecture/adr/0030-retain-graphql-for-management.md); OpenDAL, the four supported storage families, default SeaweedFS and capability semantics from [ADR 0037](../../architecture/adr/0037-separate-product-capabilities-from-deployment-profiles.md); native pg-boss and existing Sharp/FFmpeg/FFprobe processing. No additional job framework, storage router or live-toggle system is proposed.

| ID    | Selection to validate     | Recommendation and consequence                                                                                                                                                                                      | Status               |
| ----- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| P03-N | Business names            | Separate `ImportSubmission` and `MediaProcessingSubmission`; share the approved `queued`, `processing`, `succeeded`, `failed` status vocabulary, without a generic workflow aggregate                               | Validated 2026-12-01 |
| P03-S | Storage contracts         | Infrastructure implements framework-free `FileStorage` operations using opaque `FileReference` values; separate authorized media delivery and private import-input ports prevent accidental grants for source input | Validated 2026-12-01 |
| P03-Q | Consumer organization     | Distinct native pg-boss queues and concurrency budgets for imports and media; configured ordinary-worker pools reuse one worker artifact and typed application handlers                                             | Validated 2026-12-01 |
| P03-R | Submission reconciliation | Client-generated submission identity plus a durable server receipt; identical deliberate imports receive distinct identities, while uncertain retries reconcile the original submission                             | Validated 2026-12-01 |

Record qualified upload/item limits, processing concurrency, grant lifetimes and finite staging retention in configuration documentation. These operational values must protect accepted unfinished work and must not silently change the approved stored-history policy.

## Starting points

Apply the [official Nest module audit](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#official-nest-module-audit): retain OpenDAL's approved provider coverage, native pg-boss and transactional application receipts. `@nestjs/storage` would require extra provider adapters, while `@nestjs/outbox` would duplicate delivery ownership. `@nestjs/idempotency` does not replace atomic submission/publication receipts. Reuse the selected adapter's native bounded upload/streaming support; preserve Sharp/FFmpeg processing. This phase extends Phase 02 integrations without replacing them.

Inspect the retained [media application service](../../../../application/backend/src/modules/media/src/application/services/media-mutation.service.ts), [upload source port](../../../../application/backend/src/modules/media/src/application/ports/media-upload-source.port.ts), [S3 implementation](../../../../application/backend/src/modules/media/src/infrastructure/s3-media-object-storage.ts), [processor](../../../../application/backend/src/modules/media/src/infrastructure/processing/sharp-ffmpeg-media-processor.ts) and [media configuration token](../../../../application/backend/src/modules/media/src/infrastructure/media-config.token.ts). Phase 02 will already have replaced their Prisma persistence consumers; use those final adapters rather than recreating them.

Reuse the existing [quiz import use case](../../../../application/backend/src/modules/games/src/application/types/quiz/use-cases/create-quiz-from-import-use-case.ts), [prediction import use case](../../../../application/backend/src/modules/games/src/application/types/prediction/use-cases/create-prediction-from-import-use-case.ts), parsers, authoring validation, permissions, frontend forms and media presentation. Preserve all supported input formats and existing editor/host media audiences. This phase adds neither player media, avatar redesign nor new binary archive formats.

## Ordered implementation

### 1. Complete storage configuration and adapters

Extend the startup configuration and public capability projection from Phase 02. Media or imports requires an explicitly valid storage configuration; both disabled requires none. Resolve one provider in infrastructure, with no provider checks in domain, application, GraphQL payloads or frontend components. Do not select another provider after a runtime failure.

Apply the validated P03-S boundary from ADR 0037: one `FileStorage` contract with opaque `FileReference` values, and narrow authorized-media/private-import ports backed by the same configured adapter. References confer no access rights; keep current permission and audience checks in application use cases.

Implement that shared contract and provider integration in `@pleey/backend-file-storage` at `application/backend/src/platform/file-storage/`, following [ADR 0042 B05](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md#b05-file-storage-package-ownership-validated-2026-12-02). Its contract export must not load provider SDKs; provider implementation exports are infrastructure-only and cannot import business modules or roles. Keep narrow authorized-media/private-import adapters and business rules in their owning modules. Introduce the real package with this phase's complete implementation and update package/import lint in the same change.

Use the official OpenDAL Node binding for S3-compatible services, persistent filesystem, Azure Blob Storage and Google Cloud Storage. Qualify the actual binding's native binaries and operations on both image architectures, not the broader Rust catalog. Keep provider clients, credentials, signing and native errors behind the adapter. Expose bounded streams and opaque references; reject unsafe paths, names and untrusted redirect destinations.

Every authorized media request uses one application URL and the same permission/audience/readiness checks. Object storage uses a bounded signed redirect; persistent filesystem uses HTTP streaming. Implement GET, HEAD, ranges, content disposition, MIME type, cancellation, backpressure and private caching on the actual HTTP adapter. Never proxy object bytes through a room or grant import-source downloads to browsers.

When storage is required and a new installation has no explicit provider, provision one persistent community SeaweedFS instance. Compose and Helm must persist objects and metadata, initialize private credentials/buckets, isolate administration and preserve exclusive volume ownership during replacement. Explicit external or filesystem configuration omits SeaweedFS. Preserve existing installation choices on upgrade. Document non-HA behavior and shared-filesystem requirements for independent readers/writers.

### 2. Add durable submissions and native queue handlers

Extend Phase 02's `@pleey/backend-jobs` infrastructure selected in [ADR 0042 B13](../../architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md#b13-ordinary-job-infrastructure-ownership-validated-2026-12-02). Business modules own the processing handlers and acceptance/publication operations; `backend-worker` owns consumption and execution settings.

Apply validated P03-Q from ADR 0039: distinct native import/media queues and concurrency budgets, configured pools sharing one worker artifact and typed handlers, and reserved capacity for cleanup and enabled email. Define fixed process counts and total database/resource budgets for PostgreSQL; keep PGlite consumers inside its existing combined owner. Later autoscaling consumes these bindings without replacing them.

Implement the fixed-pool boundary subsequently validated in [P05-P](../../architecture/adr/0035-operate-game-workers-with-safe-drain-and-recovery.md#ordinary-worker-pool-configuration-review): named `backend.roles.worker.pools` entries with queue bindings, per-process concurrency/database limits, resources and fixed replicas. Each separately deployed PostgreSQL pool uses one Deployment and the common worker image. Validate known capability-compatible queues, one pool definition per queue and complete enabled-queue coverage. Normalize settings in startup composition and pass native options to infrastructure, keeping handlers unchanged. Phase 05 adds autoscaling fields/resources to this structure; do not introduce dormant autoscaling configuration here.

Implement the validated P03-N records from ADR 0030: `ImportSubmission` and `MediaProcessingSubmission`, with the shared approved status vocabulary and operation-specific validation/publication. Add reviewed Drizzle migrations for submission identity, authorized scope, immutable input reference, status, result receipt and safe diagnostics. Keep native queue metadata under pg-boss ownership. Public job identifiers alone never grant status, cancellation or result access.

Authorize and validate bounded input before durable acceptance. Stream input to a private, immutable staged object, complete and verify it, then atomically record the submission and native pg-boss work in the existing application transaction. Return accepted only after commit. Apply validated P03-R: generate the submission identity in the browser, reuse it for uncertain retries and reconcile lost replies by that identity and protected scope. Check current access before receipt replay and reject a reused identity with different immutable semantic input. An explicit new submission receives a new identity even for identical content. Do not promise an atomic transaction spanning object storage and the database.

Handlers load durable input and parse/process outside short publication transactions. Import validation reports useful item/field locations without leaking other users' content. Invalid input fails the whole submission; no partially published quiz/prediction or silent item skipping. Preserve Phase 02's duration/points rules without another normalization migration.

Publish an imported resource, all its items, result receipt and successful submission status in one authorized transaction. Recheck current permissions and publication preconditions. On redelivery, reconcile the durable receipt rather than creating another resource. Use pg-boss retries for transient failures; validation/permission failures have explicit terminal outcomes. A corrected file is a new submission.

Media processing reuses supported transformations with bounded file size, CPU/memory, subprocess runtime and concurrency. Keep intermediate/output keys private and immutable. Publish only verified ready outputs and guarded database references. Late worker completion, superseded media or a removed target cannot republish obsolete output. Storage failures remain observable; they must not produce a successful ready asset.

### 3. Deliver the complete user journey

Update GraphQL schema and generated frontend operations together. Submission returns stable identity and truthful queued status; the UI recovers authorized status/results after reload and shows localized processing, completion and actionable failure. Reuse existing forms, design system and accessibility patterns.

Use bounded status refresh while a management view needs it, stop on terminal state/unmount and isolate responses by current identity/resource. Do not add a competing live-game channel or poll processing state during ordinary player gameplay. Reconcile ambiguous submission outcomes before offering an explicit new attempt; never interpret an aborted browser request as cancellation of accepted work.

When media is disabled or unavailable, preserve stored references, text gameplay and a readable built-in theme. Explain unavailable media without removing questions, changing scoring or revealing hidden content. Imports can operate with media disabled. Disabled consumers do not start optional SDKs/services; accepted work remains durable and can resume through native pg-boss behavior when enabled again.

### 4. Finish cleanup, migration and operations

Inventory legacy object keys, database references and migration helpers. Preserve reachable existing media by retaining compatible key/reference semantics or performing an explicit verified migration with resumable receipts. Changing provider configuration does not copy data: document a controlled transfer of objects/metadata, verify references/checksums and switch only after success. Never silently delete the old store.

Use bounded cleanup through the existing job foundation for unaccepted staging objects and terminal temporary artifacts. Prove that cleanup cannot remove input referenced by unfinished/retryable work, ready output, played content or a recovery set. Record finite retention and retry handling; do not use object age alone as evidence that an accepted job is abandoned.

Move heavy transformations into ordinary processing consumers and remove synchronous processing from request paths. Apply B15 to media and theme processing: rules/ports remain in their business modules, while Sharp/FFmpeg/FFprobe implementations, native dependencies and relevant tests move to `backend-worker`. Update the worker role package/image, subprocess lifecycle, dependency/license inventory, readiness, queue observations and total connection budgets. Remove the old adapter owners and processing-only dependencies from reusable modules in the same cutover; shared storage ports/adapters remain reusable. Extend the existing architecture checks and verify actual transitive image contents: HTTP/realtime-only images must not inherit processing-only SDKs/binaries, while `backend-bundle` includes its worker dependencies. With PGlite, the combined process shares its existing database owner and bounded consumers; separate processes cannot mount the same embedded directory.

Extend backup/restore procedures to coordinate database state with referenced objects, staged input and required storage metadata. Reconcile an incomplete set before re-enabling consumers. Preserve durable acceptance across worker death and bounded shutdown; do not keep an HTTP request alive for an entire job.

Remove direct S3 SDK consumers replaced by OpenDAL, old provider-specific configuration/delivery branches, synchronous import publication, duplicate cleanup loops and superseded processor wrappers. Retain the processing libraries, pure parsers and Phase 02 repositories that remain useful. Update generated guides/screenshots/translations and Compose/Helm examples in this PR.

## Acceptance and failure coverage

| ID      | Required proof                                                                                                                                                 | Layer                                              |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| P03-T01 | Supported storage contract on S3/SeaweedFS, filesystem, actual Azure and actual Google Cloud; native AMD64/ARM64 binding loads                                 | Provider integration and images                    |
| P03-T02 | Media/import capability combinations provision exactly required services; external configuration never also provisions the default store                       | Startup plus Compose/Helm                          |
| P03-T03 | One authorized media URL delivers GET/HEAD/ranges correctly; private caching, expired grants, unsafe paths/origins, cancellation and backpressure are enforced | Actual HTTP/provider integration                   |
| P03-T04 | Upload failure, lost acceptance reply, database rollback and duplicate delivery cannot lose accepted input or create duplicate work/results                    | Storage/database/pg-boss failure injection         |
| P03-T05 | Existing formats, defaults and authoring rules work; malformed input fails atomically with bounded useful diagnostics                                          | Existing parser tests plus publication integration |
| P03-T06 | Revocation/deletion/replacement races and stale worker completion cannot publish unauthorized or obsolete output                                               | Real transactional publication                     |
| P03-T07 | Processing/reload/result UI is translated, accessible and identity-isolated; uncertain submission is reconciled                                                | Browser plus focused components                    |
| P03-T08 | Worker shutdown/crash, exhausted retry, subprocess timeout and enable/disable/re-enable preserve accepted work and bounded resources                           | Native workers on both database providers          |
| P03-T09 | Staging/output cleanup cannot delete protected work, played assets or ready references; failed cleanup is retryable                                            | Storage/database integration                       |
| P03-T10 | Existing media upgrade and coordinated database/storage restore preserve usable files and reconcile pending jobs                                               | Isolated migration/restore                         |
| P03-T11 | Processing saturation respects ordinary-worker/database budgets and Phase 02's protected gameplay latency                                                      | Mixed gameplay/processing load                     |
| P03-T12 | SeaweedFS restart/replacement restores metadata and objects; exposed endpoints/credentials follow the approved private topology                                | Actual Compose/Helm                                |
| P03-T13 | Provider-specific application branches, old synchronous paths and duplicate schedulers are removed; guides/generated contracts are current                     | Reference/guard/build checks                       |

Mocks or emulators supplement but do not replace the real cloud-provider qualification required by ADR 0037. Run the root checks introduced in Phase 01, affected existing tests, full product smoke and provider/deployment gates. Record actual storage costs/resources and clean up test data through the isolated installation's lifecycle.

## Merge and handoff

- [ ] Owner validated P03-N/S/Q/R and the implementation records qualified bounds and retention.
- [ ] Every enabled supported provider and submission path is complete, including upgrade, failure, disabled behavior and restore.
- [ ] P03 acceptance outcomes have actual evidence; CI passes on the final commit.
- [ ] No request, UI or accepted job depends on Temporal or a future fleet implementation.
- [ ] Phase 04 adds distribution without replacing storage, job publication, identity or persistence.

Integration reference: [official OpenDAL Node binding](https://opendal.apache.org/docs/nodejs/). Available binding capabilities must still pass the provider and image gates above.
