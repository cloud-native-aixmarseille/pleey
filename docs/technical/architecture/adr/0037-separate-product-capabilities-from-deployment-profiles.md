# ADR 0037: Configure optional product capabilities without deployment profiles

- Status: Accepted
- Proposed date: 2026-11-25
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) introduced startup capabilities. [PR #633](https://github.com/cloud-native-aixmarseille/pleey/pull/633) delivered media and imports with S3-compatible and filesystem storage. [PR #641](https://github.com/cloud-native-aixmarseille/pleey/pull/641) added distributed parties. Native Azure Blob and Google Cloud Storage remain deferred.
- Production scope: [ADR 0043](./0043-require-postgresql-for-production-persistence.md) supersedes the persistent PGlite provisions below. Production requires PostgreSQL.

## Context

An open-source installation must not require every service needed by a large deployment. Product capabilities should determine dependencies while deployment configuration determines endpoints, provisioning, resources and replicas. Named deployment profiles would unnecessarily couple those choices.

## Decision

### Capabilities and dependencies

Use one codebase with independently configured capabilities, without named runtime profiles. Core functionality includes text quizzes/predictions, authoring, accounts and permissions, guests, private-party admission, scoring, durable results/history, existing progression and required cleanup. Baseline request protection applies in every supported configuration. New report/export features are deferred under [ADR 0032](./0032-persist-game-commands-and-fence-runtime-ownership.md#history-and-deferred-reporting).

| Capability or requirement                  | Required infrastructure when enabled                                                     | Behavior when disabled                                                                               |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Core persistence and ordinary durable jobs | PostgreSQL or PGlite, Drizzle and native pg-boss                                         | A supported database is always required                                                              |
| Email                                      | SMTP and eligible delivery consumers                                                     | No SMTP service/client/secret requirement; account access and supported recovery remain available    |
| Uploaded media                             | Supported durable file/object backend and processing consumers                           | Text gameplay remains available; stored media and references are preserved                           |
| Imports                                    | Supported durable file/object backend for private input staging and processing consumers | No import submission/consumers; existing data is preserved                                           |
| CAPTCHA protection                         | Valkey and CAPTCHA integration                                                           | Other request protections remain active                                                              |
| Distributed parties                        | PostgreSQL, Valkey, Temporal, native distributed Colyseus adapters and fleet integration | Exactly one realtime process, native local coordination and no Temporal/fleet-controller requirement |
| External diagnostics                       | Configured telemetry endpoint, optionally a provisioned collector                        | Basic logs and health remain available                                                               |

If both media and imports are disabled, no storage backend is required. If both CAPTCHA and distributed parties are disabled, no Valkey service is required. Neither ordinary jobs nor independent HTTP/ordinary-job replicas on PostgreSQL require Temporal. Distributed parties retain their dependencies even when temporarily configured with one realtime replica.

For new installations, email, uploaded media, imports and CAPTCHA are off by default. External diagnostic export and collector provisioning are also off unless configured. Preserve effective existing settings on upgrades. [ADR 0038's PGlite default](./0038-assess-embedded-and-server-database-backends.md#provider-selection) requires distributed parties off; the two-realtime-worker development setup explicitly uses PostgreSQL and distributed parties.

A single realtime installation accepts restart and maintenance interruptions with committed data and recoverable work preserved. It does not pretend to provide handover without a destination. Enabling distributed parties introduces the complete [ADR 0035 lifecycle](./0035-operate-game-workers-with-safe-drain-and-recovery.md), independent of whether load-based autoscaling is enabled.

### Startup configuration with OpenFeature

Use `@openfeature/server-sdk`, its compatible core dependency and `@openfeature/env-var-provider`, bound through ordinary Nest DI. Resolve validated capabilities once at startup after provider readiness. Expose a narrow framework-free application capability port and a safe frontend projection. Do not introduce a Nest wrapper, flagd, live file watching, user targeting, a toggle administration UI or a custom feature platform.

[ADR 0042 B12](./0042-review-backend-feature-and-runtime-boundaries.md#b12-capability-package-ownership-validated-2026-12-02), validated on 2026-12-02, assigns this capability contract, immutable snapshot and provider integration to `@pleey/backend-capabilities` at `application/backend/src/platform/capabilities/`, introduced in Phase 02. Shared input reading stays in `backend-configuration`; composition selects the required modules from the resolved snapshot. Keep contract exports framework-free and native provider exports in infrastructure. The frontend consumes the existing public projection and browser-safe vocabulary, never the backend package.

Use one typed capability vocabulary with the following environment mapping, validated in P02-C on 2026-11-30:

| Application/public key | Environment name                       |
| ---------------------- | -------------------------------------- |
| `email`                | `PLEEY_CAPABILITY_EMAIL`               |
| `media`                | `PLEEY_CAPABILITY_MEDIA`               |
| `imports`              | `PLEEY_CAPABILITY_IMPORTS`             |
| `captcha`              | `PLEEY_CAPABILITY_CAPTCHA`             |
| `distributed-parties`  | `PLEEY_CAPABILITY_DISTRIBUTED_PARTIES` |

The configuration adapter evaluates `pleey-capability-<key>` using the provider's native constant-case conversion. Keep that namespace mapping at the configuration boundary; business/frontend code uses the short keys. Expose only effective boolean values through the public capability projection, without credentials, endpoints or topology. Database/storage selections, replica counts and diagnostic export remain typed infrastructure settings. Validate explicit boolean inputs and unknown keys in the capability namespace before accepting SDK defaults; the provider's documented fallback behavior does not satisfy the required configuration-error policy. Preserve the approved new-install defaults and effective upgrade settings.

[ADR 0041 P01-C](./0041-rebuild-helm-delivery-with-explicit-ownership.md#a-small-explicit-configuration-contract), validated on 2026-12-01, places this boolean projection in the public backend configuration endpoint established in Phase 01. Phase 02 extends that same endpoint and frontend loader; other explicitly allowed public settings remain separate from the boolean capability object. There is no second frontend flag source.

Environment access stays in backend configuration. Endpoints, credentials, limits and resources remain ordinary typed configuration, not feature flags. Missing settings use documented defaults; malformed explicit values, unknown capability keys and provider failure produce actionable configuration errors. Do not silently disable protections on evaluation failure.

Compose the required modules, adapters and consumers from that immutable configuration. A disabled capability brings no unnecessary clients, credentials, consumers or readiness dependencies. Where DI requires a disabled implementation, it rejects unsupported operations explicitly rather than reporting false success. Keep management contracts stable and enforce capability checks in application use cases, not only hidden buttons.

An enabled service outage is an unavailable dependency, not an automatic configuration change. All roles use consistent settings through the normal deployment/restart process. Domain rules and application ports do not import OpenFeature or deployment configuration types.

### Storage interface and delivery

Use Apache OpenDAL's official Node binding inside infrastructure, behind framework-free file/object ports. Storage selection is configuration; application workflows, reference identities, management contracts and public media URLs stay the same.

[ADR 0042 B05](./0042-review-backend-feature-and-runtime-boundaries.md#b05-file-storage-package-ownership-validated-2026-12-02), validated on 2026-12-02, assigns the shared file contract and provider integration to `@pleey/backend-file-storage`, introduced with the complete Phase 03 storage implementation. Business modules retain their narrow access ports, authorization, processing and lifecycle rules. The contract entry point loads no provider SDK; infrastructure alone imports provider implementation exports.

Use one framework-free `FileStorage` interface and opaque `FileReference` identifiers across all supported providers, validated in P03-S on 2026-12-01. Narrow application ports distinguish authorized media delivery from private import-input access while using the same configured storage adapter. Import inputs must not expose browser download grants or depend on processed-media types. Keep provider clients, keys, credentials, signing and native errors inside infrastructure; neither business code nor frontend payloads branch on a storage provider. A reference identifies a file, not permission to access it: enforce current audience/scope/readiness checks through the appropriate use case. Do not duplicate storage implementations for the two access paths or add a generic provider router.

The initial validated selection covered four backend families. The Phase 03 release scope below supersedes its Azure/GCS inclusion:

| Backend                                    | Deployment requirement                                                                               | Delivery behind the common authorized media URL |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| S3-compatible service, including SeaweedFS | Private durable service, internal and browser-reachable endpoints as appropriate                     | Bounded native signed redirect                  |
| Persistent filesystem                      | Durable paths accessible to every authorized reader/writer; shared storage for independent consumers | HTTP streaming                                  |
| Native Azure Blob Storage                  | Configured private account/container and credentials                                                 | Bounded native signed redirect                  |
| Native Google Cloud Storage                | Configured private bucket and credentials                                                            | Bounded native signed redirect                  |

#### Phase 03 provider scope, validated 2026-12-05

Release S3-compatible storage, with community SeaweedFS as the default provisioned service, and persistent filesystem storage. Defer native Azure Blob Storage and Google Cloud Storage until dedicated real-service qualification is available. The owner approved this narrower scope because no suitable Azure/GCS qualification resources are available; emulator results do not establish native cloud support.

Remove unfinished Azure/GCS adapters, provider settings, credential mappings and examples from Phase 03. Keep the common OpenDAL-backed interface, opaque references and authorized delivery boundary. Adding another provider later requires its complete integration and real-service checks; do not retain dormant branches or advertise unqualified support.

All S3/filesystem, native image architecture, migration/restore, private delivery and Compose/Helm gates remain required in the [Phase 03 plan](../../plans/0027-0036-architecture-modernization/phase-03-media-imports-and-storage.md#acceptance-and-failure-coverage). This changes the supported provider set, not those guarantees.

External services work with any valid runtime topology. Do not equate S3 with AWS, node-local disk with shared storage, or OpenDAL's wider catalog with qualified support for every backend.

Every new media request uses the same application authorization, audience and ready-asset checks before delivery. Keep object bytes away from realtime workers and WebSockets. Object stores deliver directly after authorization; filesystem streaming is the explicit exception to [ADR 0018](./0018-support-media-on-quiz-questions.md). There is no user-selected delivery mode or automatic fallback to a different provider/relay when a configured backend fails.

Qualify GET/HEAD, ranges, private cache behavior, backpressure, cancellation, safe filenames, trusted redirect origins, browser reachability and bounded grant lifetimes. Signed grants may remain usable until expiry after authorization changes; stopping a filesystem stream and revoking an already issued object URL are not identical. Do not log grants or expose credentials. Provider selection does not migrate existing objects.

Preserve the existing editor/host media audience and supported uploaded question/theme-background behavior. This decision does not extend delivery to player media, avatars or new formats. Retain Sharp, FFmpeg and FFprobe where existing transformations require them. Import inputs stay private to processing workflows, without browser download grants.

### Default provisioned storage

When a new installation enables media or imports without selecting a backend, provision community SeaweedFS through Compose or Helm. With both capabilities disabled, provision none. Explicit filesystem or external-provider configuration does not create SeaweedFS; upgrades preserve existing choices.

Use one persistent SeaweedFS instance independently of application worker counts. The initial Kubernetes reference uses one persistent volume and a replacement strategy that preserves exclusive ownership. Persist both objects and required metadata. Increasing replica count is not a valid way to turn this topology into replicated storage.

Require configured or generated private credentials and private buckets; missing credentials must not yield anonymous S3 access. Keep administration and unused protocol endpoints private or disabled. Qualify storage layout, image/chart versions, initialization, restart, restore, replacement and capacity. This default is not HA. Installations may configure an externally managed replicated service; a bundled replicated topology requires a separate design review.

### Changing capabilities

Release transitions follow
[ADR 0044](./0044-isolate-release-migrations-from-serving-code.md), validated
on 2026-12-05. An upgrade with existing media requires a durable conversion
destination even when media delivery is disabled; missing storage fails upgrade
preflight without modifying the installation. Fresh installations without
media/imports still require no storage. This release-upgrade requirement does
not add a background compatibility consumer or a live capability-toggle system.

Use ordinary configuration edits and deployment restarts. These are infrequent administration actions, so do not build an atomic live-toggle protocol, dependency scanner or additional workflow engine. Preserve data, references, history, accepted work and persistent volumes when disabling a feature.

When media is off or temporarily unavailable, keep text gameplay and host controls working. Show translated unavailable-media feedback and a readable built-in theme fallback while preserving the saved selection. Some media-dependent questions may become unsuitable to play; do not silently remove them, reveal hidden content or rewrite points.

Omit disabled consumers and reuse native pg-boss shutdown/retry/failure handling. Eligible accepted work can resume when its capability returns; do not add a second feature-specific waiting state machine. Enabled-service failures may use display fallbacks but remain observable failures. Invalid required configuration still fails validation.

Do not issue new media grants while media is disabled. Previously issued grants can remain usable until expiry, and already downloaded bytes cannot be recalled. No requirement to wait for every party to finish is added to configuration changes.

### Related proposal

[PR #610](https://github.com/cloud-native-aixmarseille/pleey/pull/610) remains open at the owner's request. Any overlapping implementation must align with this final startup-configuration contract and [ADR 0028's account recovery](./0028-unify-authentication-with-better-auth.md#account-recovery-and-administration); its live flagd toggles and password-recovery disablement are not selected here. [Issue #596](https://github.com/cloud-native-aixmarseille/pleey/issues/596) remains implementation work.

## Consequences and implementation gates

Disabled capabilities remove real service requirements while preserving one product architecture. OpenDAL centralizes provider integration, but each backend still needs durability, permissions and delivery qualification. Single-instance SeaweedFS reduces default infrastructure while accepting storage downtime during failure or replacement.

Phase 02 qualifies capability composition, email/CAPTCHA and account recovery without email. Phase 03 qualifies processing, S3-compatible and filesystem storage, optional provisioning and disabled/unavailable-media behavior, following the provider scope validated on 2026-12-05. Phase 04 qualifies distributed dependencies and their absence when disabled. Use real backend integration checks; mocks and local emulators alone do not establish support for additional cloud providers.

No profile-specific code, optional-service startup dependency, provider branch in domain/frontend code or duplicate legacy storage path should remain after its replacing phase. Exact limits, grant durations and deployment versions remain implementation qualification items.

## References

- [OpenFeature Node SDK](https://openfeature.dev/docs/reference/technologies/server/javascript/)
- [OpenFeature environment-variable provider](https://github.com/open-feature/js-sdk-contrib/tree/main/libs/providers/env-var)
- [Apache OpenDAL Node binding](https://opendal.apache.org/docs/nodejs/)
- [SeaweedFS](https://github.com/seaweedfs/seaweedfs)
