# ADR 0027: Make application capabilities optional and toggle features with OpenFeature

- Status: Rejected
- Proposed date: 2026-11-27
- Accepted date: N/A
- Outcome: Not adopted. [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md) decides optional capabilities; this proposal is retained as history.

## Context

Issue [#596](https://github.com/cloud-native-aixmarseille/pleey/issues/596) asks for a way to run Pleey without some capabilities, starting with media and email. When this record was proposed, the backend could not boot without them: its configuration required the media storage and SMTP settings, the media and identity modules always bound their S3 and SMTP adapters, and the backend Helm chart refused to render without media credentials.

Two different needs hide behind "feature flag":

- **Capability**: a deployment has, or does not have, the infrastructure a feature needs, such as an object store or an SMTP relay. It is known at deploy time and changes with a deployment.
- **Operational toggle**: an operator turns a working feature off for a while, for example media uploads during a live event because they are slow or abused, without a restart that drops game sockets.

## Decision Drivers

- An instance boots and runs without object storage or SMTP when those features are off; when a capability is on, its configuration stays required and validated.
- A flag never turns on a feature whose infrastructure is not configured.
- The server enforces availability; the frontend only hides what the server refuses.
- Use cases do not depend on a flag vendor SDK, and the boundaries of [ADR 0002](./0002-use-clean-architecture-with-strict-boundaries.md) hold.
- Existing deployments keep working without changing their values.

## Considered Options

### Option 1: Environment capabilities only

One boolean per capability. Enough for an instance without S3, but no path to toggles without a restart.

### Option 2: Capabilities modelled as flags

A flag could enable media on an instance that has no bucket.

### Option 3: Vendor flag SDK

Unleash, or Kiponos as suggested on the issue. Ties use cases and tests to one SDK and adds a service to every self-hosted instance.

### Option 4: Application port now, OpenFeature later

Delays the runtime toggle.

### Option 5: Configuration-owned capabilities plus OpenFeature and flagd for toggles

Capabilities as typed optional configuration; toggles evaluated through the OpenFeature server SDK behind an application port, with the flagd provider reading a mounted file. A feature is available only when its capability is on and its toggle is not off.

## Decision

Not adopted. The proposal selected option 5: `MEDIA_ENABLED` and `PASSWORD_RECOVERY_ENABLED` switches defaulting to `true`, disabled adapters rejecting uploads and password recovery, fail-open toggles read by the flagd provider from a mounted JSON file, a public GraphQL `featureAvailability` query, and matching Helm values. The owner-validated modernization records decide each element instead:

| Proposal element                                                       | Outcome                                                                                                                                                                                      | Decided in                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Optional media and email, so an instance boots without storage or SMTP | Adopted in substance: independent `email`, `media`, `imports`, `captcha` and `distributed-parties` capabilities, off for new installations, effective existing settings preserved on upgrade | [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#capabilities-and-dependencies)                                                                                                                                         |
| `MEDIA_ENABLED` and `PASSWORD_RECOVERY_ENABLED`, default `true`        | Replaced: `PLEEY_CAPABILITY_*` settings evaluated once at startup through the OpenFeature environment-variable provider                                                                      | [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#startup-configuration-with-openfeature)                                                                                                                                |
| Application port checked in use cases                                  | Adopted in substance: framework-free capability port and immutable snapshot in `@pleey/backend-capabilities`, enforced in application use cases                                              | [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#startup-configuration-with-openfeature), [ADR 0042 B12](./0042-review-backend-feature-and-runtime-boundaries.md#b12-capability-package-ownership-validated-2026-12-02) |
| Runtime toggles through flagd and a watched file                       | Not selected: no flagd, no live file watching, no live-toggle protocol; a change is a configuration edit and a restart                                                                       | [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#changing-capabilities), [ADR 0042 B12](./0042-review-backend-feature-and-runtime-boundaries.md#b12-capability-package-ownership-validated-2026-12-02)                  |
| Toggles fail open on a missing flag or provider error                  | Not selected: malformed values, unknown keys and provider failure are configuration errors                                                                                                   | [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#startup-configuration-with-openfeature)                                                                                                                                |
| Password recovery refused for every address when email is off          | Not selected: signup and login stay available without email delivery, and recovery stays possible through protected administrator-assisted recovery                                          | [ADR 0028](./0028-unify-authentication-with-better-auth.md#account-recovery-and-administration), [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#related-proposal)                                                     |
| Public GraphQL `featureAvailability` query                             | Replaced: boolean projection in the public backend configuration endpoint, with no second frontend flag source                                                                               | [ADR 0041](./0041-rebuild-helm-delivery-with-explicit-ownership.md#a-small-explicit-configuration-contract), [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#startup-configuration-with-openfeature)                   |
| No Nest wrapper, user targeting deferred                               | Same outcome: no Nest wrapper and no user targeting                                                                                                                                          | [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#startup-configuration-with-openfeature)                                                                                                                                |
| Helm `media.enabled` and `passwordRecovery.enabled` switches           | Replaced: the chart separates enabling a capability, selecting its provider and provisioning that provider                                                                                   | [ADR 0041](./0041-rebuild-helm-delivery-with-explicit-ownership.md#a-small-explicit-configuration-contract)                                                                                                                                        |

## Consequences

### Positive

- One capability mechanism: startup configuration with one vocabulary shared by the backend and its public projection.
- No flag service, watched file or extra provider to operate on self-hosted installations.

### Negative

- Changing a capability takes a configuration edit and a restart of every serving role.
- The mid-event need, turning a working feature off without a restart, is knowingly not covered. A single realtime installation accepts restart interruptions under [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#capabilities-and-dependencies).

### Follow-Up

- Reopening runtime toggles needs a new ADR backed by evidence, such as an incident that a restart could not handle, not a revival of this record.
- Implementation of optional capabilities follows ADR 0037 and the [modernization plan](../../plans/0027-0036-architecture-modernization/index.md); #596 tracks it.
