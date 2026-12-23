# ADR 0042: Review backend feature and runtime boundaries

- Status: Accepted
- Proposed date: 2026-12-02
- Accepted date: 2026-12-03
- Owner validation: B01-B07 business packages, database/file-storage ownership, configuration/composition ownership and physical package grouping, plus B14 business-module integration contracts, validated on 2026-12-02.
- Runtime review: B08 configurable common startup, B09 bootstrap/image recipes, B10's `docker/{images,compose}` layout, B11 telemetry, B12 capabilities, B13 ordinary-job infrastructure, B15 runtime-specific adapter ownership and B16 Nest injection decorators in domain/application validated on 2026-12-02. B10 supersedes the earlier flat image paths while preserving the approved startup and package responsibilities.
- Review completion: All B01-B18 decisions are owner validated. B17 records the backend primitives shared across modules. B18 refines the source roots and shared domain entry points.
- Implementation: [PR #616](https://github.com/cloud-native-aixmarseille/pleey/pull/616) adopted the package boundaries. [Phases 02-05](../../plans/0027-0036-architecture-modernization/index.md#phase-validation) delivered the runtime packages and adapters. [ADR 0044](./0044-isolate-release-migrations-from-serving-code.md) supersedes the original upgrade ownership.
- Production scope: [ADR 0043](./0043-require-postgresql-for-production-persistence.md) supersedes the persistent PGlite provisions below. Production requires PostgreSQL.

- Responsibility refinement: [ADR 0045](./0045-enforce-business-rule-ownership.md) records the owner's 2026-12-06 enforcement request for business rules, including atomic adapters and release upgrades.
- Module ownership refinement: [ADR 0046](./0046-enforce-business-module-ownership.md) records the owner's 2026-12-07 requirement that rules and mutations stay with their business owner, including narrow native transaction participants.

## Context

The owner requested a review of the backend structure implemented in
[PR #616](https://github.com/cloud-native-aixmarseille/pleey/pull/616).
[ADR 0039](./0039-separate-management-and-game-runtimes-in-one-workspace.md)
defines the current sibling packages and independently deployable roles.

The inspected Phase 01 tree has several sources of ambiguity:

- `backend/shared` owns most backend business code, reusable adapters,
  configuration and database assets; its name does not explain that scope.
- `backend/http` currently hosts both HTTP and Socket.IO realtime behavior.
- Technical layers precede business features, spreading one feature across
  several directory trees.
- `app` and `application` have different meanings, and configuration and
  composition are distributed across packages.
- Organization, project and theme use cases are grouped under `workspace`,
  while their domain and infrastructure code use separate feature names.

The owner requested interactive review of these concerns and initially deferred
the Nest decorator policy. B01-B15 concern source organization and ownership.
B16 records the completed review: allow Nest injection decorators in backend
domain/application classes, revising P02-A's fully framework-free core target.

## Decision Drivers

- Make the owner and purpose of code apparent from its location.
- Keep one implementation of each business behavior and reusable adapter.
- Preserve enforceable Clean Architecture dependency directions.
- Give independently executable roles explicit source and build ownership.
- Record validated structural choices in phase plans before moving source.

## Considered Options

### B01, option 1: Keep technical layers first

Retain `src/domain/<feature>`, `src/application/<feature>` and
`src/infrastructure/<feature>`. This keeps each architectural layer together
and requires fewer source moves. A feature remains spread across multiple
trees, and consistent feature naming still needs explicit enforcement.

### B01, option 2: Put business features first

Group reusable feature code under `src/<feature>/domain`,
`src/<feature>/application` and `src/<feature>/infrastructure`. This puts a
feature's business rules, use cases and reusable adapters together while
preserving their dependency direction. Transport-specific adapters continue
to have an executable-role owner, subject to the later role-boundary review.

This requires moving imports and adapting architecture lint to the new paths.
Dependencies between features must remain explicit and acyclic. Feature names,
package boundaries and shared technical services still need separate choices;
directory grouping alone does not establish those boundaries.

### B02, option 1: One reusable backend package

Keep the feature folders in one package with explicit public exports. This
keeps build metadata small and allows feature boundaries to be enforced by
lint. Its manifest still combines the dependencies of all included features;
narrow imports alone do not ensure a narrow deployed dependency set.

### B02, option 2: Packages for cohesive business modules

Give each cohesive business module a package with its own public API and
runtime dependency declarations. Keep its domain, application and reusable
infrastructure code together. Executable roles consume the module packages
they need. Reused technical facilities have explicit, narrowly scoped owners;
the common database schema and migration history retain one owner.

This makes package ownership and dependency selection explicit, including for
the migration role. It requires more manifests and deliberate public APIs and
module dependencies. Modules remain libraries in one codebase, deployed through
the executable roles. Exact module boundaries, names and technical packages
must be validated before implementation; this is not a package-per-entity rule.

### B03, option 1: Six business modules

Use identity, workspaces, games, parties, media and themes. Workspaces owns
organizations, membership, projects and the organization dashboard; themes
has a separate owner. This gives the currently coupled default organization
and project provisioning one business-module owner and removes the current
inconsistent use of `workspace` as an application-only grouping.

Games owns reusable authored quiz/prediction content. Parties owns their live
execution, including game-type execution rules, answers, scoring and durable
participation history. An existing use case's location does not override its
business responsibility: for example, player game history currently lives
under identity but belongs to parties under this proposal.

### B03, option 2: Separate organizations and projects

Use the same boundaries as option 1, but split workspaces into organizations
and projects. This provides independent package APIs and dependency manifests
for those areas. Default provisioning currently crosses both, so that flow
would need an explicit orchestration owner and an acyclic dependency boundary.

### B04, option 1: A focused database package

Keep the application database client/connection integration, physical schema,
migration assets and schema-readiness checks in `@pleey/backend-database`.
Business-module infrastructure owns its repository adapters, queries and
use-case-specific atomic persistence operations. The database package has no
dependency on business-module implementations or executable roles.

This gives migration execution a narrow dependency and preserves one
application schema/migration owner. Physical schema changes span a package
boundary when a feature changes; related schema and feature changes still ship
in the same reviewed release.

### B04, option 2: Schema assets in each business package

Keep each feature's schema assets beside its business implementation and
assemble the complete application schema for migration execution. This improves
feature-local ownership but requires a reliable aggregation and asset-packaging
contract. The migration artifact must still avoid bringing in all feature SDK
dependencies, and cross-feature schema changes need coordinated ordering.

### B05, option 1: Keep general file storage in the media package

This uses fewer packages but makes raw import-file consumers depend on a
package that also owns media processing and publication. Storage settings and
startup would still need to work independently of the media capability.

### B05, option 2: A focused file-storage package

Use `@pleey/backend-file-storage` for the approved provider-neutral file
contract and provider integration. Media and import workflows keep their
separate access rules and use the same configured adapter. This adds a package
and public entry points, while giving general file operations an owner that
does not depend on image/audio processing or a particular business workflow.

### B06, option 1: One complete backend configuration package

Move the current aggregate `AppRuntimeConfiguration` and loader into a package
that knows all feature and runtime settings. This gives one place to inspect
settings, but couples configuration ownership to all modules and needs careful
dependency and validation scoping for small roles such as migrations.

### B06, option 2: Shared input reading, module-owned options, runtime assembly

Use `@pleey/backend-configuration` for environment/secret-file reading and
the existing reusable configuration validation mechanics. Each module owns
its typed options and their validation at an explicit configuration boundary.
A runtime's `configuration/` prepares the settings for its modules, and its
`composition/` binds modules, adapters and use cases. This keeps option
ownership next to the code that consumes it and gives runtimes explicit
validation scopes, while requiring consistent names and public configuration
exports across modules.

### B07, option 1: Keep all packages as direct backend children

Keep business modules, technical packages and executable roles as siblings
directly under `application/backend/`. This retains a short path and the
original workspace glob. As the selected roles and capabilities arrive, the
directory mixes different package purposes at the same level.

### B07, option 2: Group independent packages by purpose

Use `application/backend/modules/`, `application/backend/platform/` and
`application/backend/runtimes/` as grouping directories. Each child is a real
workspace package with its own source, manifest and output. The grouping
directories have no package manifest, runtime source or build output. This
makes package purpose visible while adding one path segment and requiring
updated workspace globs, build consumers, imports, lint and documentation.

### B08, option 1: A dedicated package for the combined deployment

Retain the previously selected `backend-combined` executable, which assembles
the public HTTP/realtime/worker module factories. This is a composition root,
not a second business implementation. It makes the supported process bundle
explicit but gives one deployment topology its own application package.

### B08, option 2: Configurable common startup composition

Keep HTTP, realtime and ordinary-job integrations as reusable role modules.
Use common startup composition to activate the roles selected for a process
by deployment configuration. A small installation can start all three together;
separate processes can activate their assigned roles. The same business
implementations and role factories serve both arrangements.

This removes a deployment-specific `combined` application package and keeps
process grouping at the startup/deployment boundary. It revises the earlier
one-executable-package-per-role rule for these serving roles. Configuration
must reject unsupported role/provider combinations, and packaging must still
qualify the previously selected separate role images and their dependencies.

### B09, option 1: A launcher depending on every role

Put all serving-role dependencies in the launcher's production manifest and
select roles at startup. This simplifies its dependency declaration but makes
ordinary deployment of that package include every declared role dependency.
Runtime role selection alone does not produce focused role images.

### B09, option 2: Shared bootstrap with explicit image recipes

Keep the common bootstrap independent of concrete role packages. Each image
has a private deployment manifest and a small entrypoint binding its available
role modules to that bootstrap. Native `pnpm deploy --prod` packages that
manifest's production dependency graph. Deployment configuration then selects
among the roles supported by the image.

This keeps deployment recipes in delivery tooling and avoids a custom bundler
or dependency-pruning algorithm. It requires a manifest and thin assembly
entrypoint for each image, but keeps startup behavior in one implementation.

### B10, option 1: Keep environment grouping for Docker service configuration

Retain `docker/development/` and `docker/production/`. The routes used by each
Compose definition are together, but shared component configuration does not
fit that distinction: the inspected local-development Compose definition also
mounts `docker/production/media.conf`. Frontend web-server configuration is
currently in the frontend application directory, separate from image delivery.

### B10, option 2: Group Docker configuration by component

Put image-owned configuration with its image recipe and supporting-service
configuration under the corresponding component in `docker/`. Keep explicit
environment suffixes only for files whose contents differ, such as Traefik
development and production routes. This removes the broad environment folders
and gives shared files one location, while requiring coordinated updates to
Compose mounts, Docker COPY instructions and release-archive contents.

### B10, option 3: Separate image builds from Compose deployment

Use the owner's proposed `docker/images/` and `docker/compose/` groups.
Image recipes, backend image manifests/entrypoints and image-owned defaults
belong under `images/`. Compose definitions and their mounted service
configuration belong under `compose/`, grouped by component. Helm stays under
`charts/` and consumes the same published application images.

This gives the extra directory level a concrete responsibility boundary.
Frontend Nginx defaults are part of its image; Traefik routes and media proxy
configuration supplied by Compose are deployment assets. The trade-off is
longer paths and coordinated changes to commands, relative paths and release
packaging. Existing Make entrypoints can retain their short names. Moving the
Compose definitions also requires explicit file selection outside their new
directory; do not retain duplicate root definitions just to preserve discovery.

### B11, option 1: Keep telemetry inside serving bootstrap

Move the existing OpenTelemetry configuration and Nest logger adapter into
`@pleey/backend-bootstrap`. This adds no package and suits today's only
production consumer, HTTP startup. Independently composed runtimes would
depend on the serving bootstrap package to reuse these diagnostics, including
its production dependency graph, or need a later extraction.

### B11, option 2: Give reusable telemetry a focused technical package

Use `@pleey/backend-telemetry` under `application/backend/platform/telemetry/`
for the existing logging/OpenTelemetry integration and its typed options.
Serving bootstrap and independent runtime composition can reuse it without
depending on one another. Each process's outer composition remains responsible
for when telemetry starts and shuts down. This adds a package and explicit
exports; it does not select another logging framework, collector or service.

### B12, option 1: Put capability evaluation in the input-configuration package

Extend `@pleey/backend-configuration` to own capability contracts, evaluation
and the selected OpenFeature adapter as well as input reading. This avoids a
package but broadens B06's deliberately narrow configuration responsibility;
application consumers would need isolated contract exports from that package.

### B12, option 2: Give capabilities a focused technical package

Use `@pleey/backend-capabilities` under `application/backend/platform/capabilities/`
for the approved immutable capability snapshot, application port and OpenFeature
integration. Keep shared input reading in `backend-configuration` and module
selection in composition. This adds a package and explicit exports while
keeping one capability owner reusable across backend roles. Introduce it with
Phase 02's working capability implementation, not as an empty Phase 01 package.

### B13, option 1: Put all pg-boss integration in the worker package

Keep queue setup, producer integration and consumption in `backend-worker`.
This adds no technical package, but HTTP/realtime producers would need to
depend on a runtime package or duplicate enqueue/transaction integration.
That does not fit the selected reusable-code and runtime dependency boundaries.

### B13, option 2: Separate reusable job infrastructure from consumption

Use `@pleey/backend-jobs` under `application/backend/platform/jobs/` for the
shared native pg-boss integration and qualified database-provider/transaction
adapters. Business modules own their jobs' meaning and application handlers;
runtime composition selects consumers and budgets. This adds a package while
allowing producers and workers to share the same integration without importing
one another's runtime code. Keep the approved engine and native queue behavior.

### B14, option 1: Export existing services and repositories broadly

Move current code into the selected packages and expose the existing domain
services/repositories so peer modules can keep importing them. This limits
initial adapter changes but makes implementation details public and preserves
the coupling currently hidden inside `backend-shared`. Folder moves alone do
not establish an acyclic package graph or clear ownership of cross-feature work.

### B14, option 2: Explicit public application contracts and narrow ports

Use direct in-process calls through public application contracts. Where a
module needs a collaborator, define the narrow port at the consuming boundary
and bind it to the owning module's application API through native composition
and a mapping adapter when needed. Preserve acyclic package dependencies,
including type-only edges. This adds explicit contracts/mapping but keeps
ordinary module collaboration separate from durable jobs and cross-process
game/workflow protocols.

### B15, option 1: Keep all feature adapters in the business package

Keep SMTP, media-processing and game-server adapters beside their business
ports. This groups every feature implementation together, but a package's
declared production dependencies reach every image that consumes it. Separate
exports or lazy imports alone do not remove those installed dependencies.
It also mixes reusable feature infrastructure with execution-specific SDKs.

### B15, option 2: Place execution-specific adapters with their runtime

Keep reusable feature persistence/integration in business modules and common
technical integration in the selected platform packages. Put transport,
processing and platform-control adapters in the runtime that actually executes
them, implementing the owning application's narrow contracts. This requires
following a port from a business module to its runtime implementation, but
makes dependency and lifecycle ownership explicit without more packages.

### B16, option 1: Allow Nest injection metadata in both core layers

Allow `@Injectable()` and `@Inject()` in domain/application classes while
keeping transport, database and other SDK behavior outside them. This limits
factory wiring, and decorated classes can still be directly constructed in
tests. It makes both layers depend on Nest imports and decorator metadata;
it would revise the framework-free target selected in P02-A.

### B16, option 2: Keep domain plain and allow Nest in application services

Keep entities and domain services independent of Nest; allow injection
decorators in use cases. This reduces application wiring and preserves a pure
domain layer, while application modules remain Nest-dependent. It creates two
injection conventions and would narrow P02-A's framework-free guarantee.

### B16, option 3: Keep both layers plain and use native Nest factory providers

Retain P02-A: domain/application classes receive ports and values through
ordinary constructors. Native `useFactory`/`inject` providers in outer
composition register them in Nest. This adds explicit provider wiring while
keeping the core's source dependencies independent of Nest. It uses the
existing container and introduces no alternative DI library or framework.

## Decision

### B01: Feature organization, validated 2026-12-02

Select B01 option 2: organize reusable backend code by business feature, then
by architectural layer inside the feature. Preserve inward dependency rules
and explicit, acyclic dependencies between features. With B02/B03, each feature
root is its package root; do not repeat the feature name inside `src/`:

```text
@pleey/backend-identity
  src/
    domain/
    application/
    infrastructure/
@pleey/backend-parties
  src/
    domain/
    application/
    infrastructure/
```

This replaces the layer-first source organization retained by ADR 0039 and the
original Phase 01 implementation. Source moves and lint adaptation will follow
the completed package and role review, so code is reorganized once against the
validated layout. B01 does not select new packages or change deployment units.

### B02: Package boundaries, validated 2026-12-02

Select B02 option 2: packages for cohesive business modules, consumed by
executable roles. Each module owns its domain, application and reusable
infrastructure code, public API and runtime dependency declarations. Reused
technical facilities have explicit owners, with one common database schema
and migration history owner. Deployment remains per executable role.

This replaces ADR 0039's single `backend-shared` package as the target reusable
backend boundary. Its current package map remains the implemented map until
the replacement is fully validated and delivered. Exact package names and the
concrete dependency map require the subsequent validations below.

### B03: Business package scopes and names, validated 2026-12-02

Select B03 option 1 with these package names and scopes:

| Package                     | Business scope                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `@pleey/backend-identity`   | Accounts, guests, authentication, sessions, recovery and profiles                                             |
| `@pleey/backend-workspaces` | Organizations, membership, roles, projects, default provisioning and organization dashboard                   |
| `@pleey/backend-games`      | Authored game catalog, quizzes, predictions, questions/options and content-import rules                       |
| `@pleey/backend-parties`    | Admission, live execution, host/player commands, game-type execution rules, scoring and participation history |
| `@pleey/backend-media`      | Media validation, processing, publication, access and asset lifecycle                                         |
| `@pleey/backend-themes`     | Theme definitions, management, permissions and associated asset rules                                         |

Generic storage providers, database/schema/migrations, telemetry, configuration
and executable roles have separate ownership decisions. Imports use the games
module for content rules; a new reporting feature remains outside this review.
The parties scope preserves current results/history behavior.

The implementation must inspect existing cross-feature imports and assign
public application APIs, ports and adapter ownership before moving source.
The current default workspace provisioning and dashboard read model are known
cross-feature surfaces; folder moves alone would not resolve their boundaries.

### B04: Database package ownership, validated 2026-12-02

On 2026-12-05 the owner validated
[ADR 0044](./0044-isolate-release-migrations-from-serving-code.md), superseding
the migration placement below. `@pleey/upgrade` at `application/upgrade/`
owns release migration execution/history and replaces the migration runtime.
The current schema/client/readiness boundary remains here. Phase 03 must deliver
the extraction and qualification; the original B04 selection follows as history.

Select B04 option 1: `@pleey/backend-database` owns shared database
client/connection integration, the physical application schema and migration
assets, and readiness/schema compatibility checks. Keep schema assets grouped
by their owning business area where supported by the selected engine. Native
library-owned schemas and migration mechanisms retain their approved owners.

`@pleey/backend-migrate` remains the executable migration role and consumes
those packaged assets. Its process runs the selected native migration command;
business modules and normal application replicas do not run migrations at
startup. The role loads only its required database/configuration dependencies.

Business repository adapters and native transaction ownership stay in each
business module's `infrastructure/`. Domain/application code consumes its
business ports, without importing the database client or ORM types. This does
not introduce a generic repository framework, transaction coordinator or new
database engine. The approved Prisma-to-Drizzle phase sequencing remains in
force. The modules share one application database and application migration
history, with explicitly retained native-library ownership.

### B05: File-storage package ownership, validated 2026-12-02

Select B05 option 2: `@pleey/backend-file-storage` owns the existing
approved `FileStorage`/`FileReference` contract and provider integration from
[ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md).
The framework-free contract has an explicit public entry point that does not
load a provider SDK. Provider implementation exports remain infrastructure
dependencies, enforced separately by architecture lint. This package cannot
import business-module implementations or executable roles.

Business modules retain their narrow media-delivery and private-import ports,
authorization checks, validation, processing and retention decisions. Their
infrastructure adapters use the shared file operations and map provider errors.
A file reference grants no access rights. Import inputs do not gain media
download grants, and general storage operations do not require processed-media
types or media-processing libraries.

With imports enabled and media disabled, imports still use configured file
storage. Disabling both capabilities requires no file-storage client or
service. Provider selection remains configuration, with the approved providers,
default SeaweedFS behavior and failure semantics unchanged.

Introduce this package with the complete shared file-storage implementation in
Phase 03, using the already selected OpenDAL integration. Phase 01 keeps the
current media-specific S3 adapter with the media module until its scheduled
replacement. Do not create an empty package, extract a temporary provider
framework or bring the Phase 03 engine replacement into Phase 01.

### B06: Configuration and composition ownership, validated 2026-12-02

Select B06 option 2 with the following ownership:

- `@pleey/backend-configuration` owns raw environment and `_FILE` secret
  reading, secret-safe configuration errors and the existing shared input
  validation mechanics. It has no dependency on business modules, provider
  clients or executable roles. Reuse existing mechanics without adding a
  configuration framework, service locator or a second loading system.
- Each business or technical module owns its typed options and validation
  rules at its public configuration boundary. This boundary must not start
  clients or consumers, load processing binaries or require module bootstrap.
  Module infrastructure may use the shared input reader; domain/application
  code receives the values it needs rather than reading the environment or
  depending on an aggregate deployment configuration object.
- Each role owns `src/configuration/` for preparing its settings
  and checking the combinations required by that role. Reuse module readers
  and schemas so key names and validation rules are not copied between roles.
  The migration role reads its database settings without requiring SMTP or
  media settings. Retain the approved startup capability rules and explicit
  invalid-configuration failures when those capabilities are introduced.
- Each role owns `src/composition/` for native Nest module/provider
  wiring. B08 assigns serving-process startup and shutdown to common bootstrap
  composition; dedicated maintenance commands retain their entrypoints. Replace the
  ambiguous role `app/config` and `app/modules` paths in the same source move.
  The `application/` layer inside business packages continues to mean use cases.

Keep raw `process.env` access restricted to the shared input boundary and
update the architecture guard paths with the move. Preserve secret-file
behavior, pre-bootstrap telemetry configuration, explicit defaults and the
public configuration allowlist. Follow the existing official Nest module audit
and immutable OpenFeature contract; this ownership decision selects no new
configuration library. B16 governs the Nest injection-decorator allowance.

### B07: Physical package layout, validated 2026-12-02

B18 supersedes the original paths below by placing these groups under `src/`.

Select B07 option 2 with the following target locations. B01-B06 and B09
select the package names and responsibilities; B07 selects their grouping
directories and paths. B08 removes the original proposal's
`combined/` application package. Image recipes remain at the location validated
in B10, outside backend application source.

```text
application/backend/
  modules/
    identity/
    workspaces/
    games/
    parties/
    media/
    themes/
  platform/
    bootstrap/
    configuration/
    primitives/         # B17, existing cross-module helpers
    database/
    telemetry/          # B11
    capabilities/       # Phase 02, B12
    jobs/               # Phase 02, B13
    file-storage/       # Phase 03
  runtimes/
    http/
    migrate/
    realtime/           # Phase 02
    worker/             # Phase 02
    admin/              # Phase 02
    coordination/       # Phase 04
    fleet-control/      # Phase 04
```

`modules/` groups the six business packages, each retaining its own
`src/domain/`, `src/application/` and `src/infrastructure/` layers. `platform/`
groups the approved shared technical packages; it does not own Helm, Compose,
cluster policy or unrelated helpers. `runtimes/` groups transport/consumer
integrations and dedicated maintenance-command composition, with each role's
`src/configuration/` and `src/composition/`. A runtime package is not necessarily
a separate process: B08/B09 control process assembly and delivery independently.

Each leaf keeps its approved package name, for example
`modules/identity/` is `@pleey/backend-identity`, `platform/bootstrap/` is
`@pleey/backend-bootstrap`, and `runtimes/http/` is `@pleey/backend-http`.
Private backend image projects use B09's `@pleey/image-<image>` names.
The frontend application source, browser-safe shared domain, end-to-end tests,
CI tooling and chart locations remain unchanged. B09/B10 separately place the
frontend image recipe under `docker/images/frontend-web/`. Other technical
owners are reviewed separately before adding packages to this map.

Every package must retain exclusive source, manifest, test and build ownership.
Grouping directories have no package manifest or runtime source. The directory
names express purpose; existing package and Clean Architecture lint must enforce
the dependency rules. This adds one path segment compared with flat siblings.
Use workspace globs `application/backend/modules/*`,
`application/backend/platform/*`, `application/backend/runtimes/*` and
`docker/images/backend-*` for the real packages introduced by the selected
phases, alongside the existing frontend/shared/test/CI roots. Do not retain
the old `application/backend/*` package glob or include grouping directories
as packages. Do not create empty packages for later phases. Phase 01 retains inherited Socket.IO behavior;
Phase 02 introduces Colyseus and ordinary workers in the approved coordinated
cutover. Multi-worker party operation remains a Phase 04 capability.

### B08: Process topology and startup composition, validated 2026-12-02

Select B08 option 2. Deployment configuration chooses the HTTP/realtime/
ordinary-worker role set for each backend process; common startup code
assembles the selected native modules and owns process/resource lifecycle.
Business modules do not inspect process grouping, deployment platforms or
database-provider choices. Keep one implementation of each role integration.

Some application startup code is still necessary: Compose/Helm cannot make
separate Node processes share the single PGlite client selected in ADR 0038.
PGlite retains one exclusively owning process with a shared client and settled
consumers before shutdown. PostgreSQL can support qualified colocated or
separate serving roles. Database provider and process grouping are separate
settings whose compatibility is checked before starting resources.

Preserve native Nest composition and public role-factory contracts. Do not
introduce a custom plugin framework, arbitrary dynamic module discovery,
service locator or duplicate lifecycle engine. The reviewed launcher must
load and start only its selected, supported roles. Product capabilities remain
separate from process-role selection, and disabled capabilities retain their
approved absence of client/service requirements.

The previous separate-image decision remains a requirement. Show the concrete
package/build graph before finalizing launcher ownership: role images must
include the common startup code and the dependency set they support. A bundle
for colocated roles includes the dependencies of those roles. A universal
image containing every SDK is not implicitly approved. Validate image contents,
startup, one-client ownership, failed startup and shutdown for each supported
artifact and role combination.

This review covers the HTTP/realtime/ordinary-worker process grouping.
Migration/admin commands and coordination/fleet-control responsibilities retain
their approved purposes unless explicitly revised. The six business modules,
database/file-storage boundaries and B06 configuration/composition separation
remain selected. This supersedes the dedicated `backend-combined` executable
and `CombinedRuntimeModule` as an implementation target. B09 selects the
concrete bootstrap/package arrangement, with physical locations selected in B07.

### B09: Common bootstrap and image recipes, validated 2026-12-02

Select B09 option 2 with these owners:

- `@pleey/backend-bootstrap` implements common serving-process startup,
  selection validation, native Nest composition and shutdown ordering. It
  receives the available role-module loaders from the image entrypoint and
  does not depend on concrete HTTP/realtime/worker packages. Reuse the selected
  configuration and database ownership contracts; keep one owner per context.
- `@pleey/backend-http`, `@pleey/backend-realtime` and
  `@pleey/backend-worker` expose their reusable role factories and integration
  code. They contain no deployment-topology branch or duplicated serving
  bootstrap. Runtime-specific SDK placement remains subject to dependency review.
- `docker/images/<image>/`, as finalized in B10, owns each private backend
  image manifest and its thin entrypoint, with private package names following
  `@pleey/image-<image>`.
  Manifests declare the bootstrap and available role dependencies. Entrypoints
  bind a fixed, explicit set of literal lazy imports to the shared bootstrap;
  they do not contain business rules, a lifecycle implementation or arbitrary
  plugin discovery. Only selected roles are loaded and started.

Use the existing TypeScript/Nest build and native `pnpm deploy --prod` flow.
Each backend image project is a real workspace deployment target with its own
narrow production manifest; application modules cannot import image projects. Preserve
the frozen lockfile and ordinary dependency declarations instead of copying
or deleting dependencies by hand. Validate the entire requested role set before
loading modules or opening resources; reject roles absent from the image or
unsupported with the selected database/capabilities.

Retain the `backend-http`, `backend-realtime` and `backend-worker` image names.
Use `backend-bundle` for the image containing these three serving roles,
introduced in Phase 02. It uses the same bootstrap and role modules, supports
the qualified single-process deployment with PGlite or PostgreSQL, and is a
delivery artifact rather than a business/application package. Migration/admin
and later coordination/fleet-control artifacts retain their separate purposes.

The owner briefly selected flat `docker/<image>/` locations on 2026-12-02;
the subsequent B10 validation supersedes those paths with separate image and
Compose ownership. Include `docker/images/frontend-web/` for the existing
production frontend image recipe; browser source remains in
`application/frontend/`. Retain one immutable web
artifact and the existing development tooling. The frontend image serves the
compiled web assets and does not use backend bootstrap or require an extra
JavaScript runtime workspace package solely for its image recipe. Shared build
stages belong in `docker/images/Dockerfile`; image folders do not require
duplicated Dockerfiles. B10 owns supporting-service configuration locations.

This introduces image-specific manifests and a few assembly lines per image.
It does not replace full qualification of Nest startup, selected SDK loading,
native dependencies, database ownership, resource shutdown or real images.

### B09 packaging evidence, 2026-12-02

Official [pnpm deploy documentation](https://pnpm.io/cli/deploy) and its
[multiple-image Docker example](https://pnpm.io/docker#example-2-build-multiple-docker-images-in-a-monorepo)
describe deploying each selected workspace project's production dependencies
to an isolated output directory. Context7 confirmed that documented route.

An isolated disposable fixture used Node 26.14.0 and pnpm 12.25.1, with a shared
bootstrap, two sample role libraries and distinct sample transitive SDK
packages. Offline install, frozen reinstall and native production deployment
passed for HTTP-only, worker-only and both-role image projects. The first two
outputs contained only their declared role graph plus bootstrap; the third
contained both. Deployed entrypoints executed; selecting a role absent from
the HTTP output failed, and the both-role output accepted a subset selection.
The temporary workspace was removed.

This verifies dependency packaging with simple JavaScript fixtures, not real
Nest startup, lazy SDK-loading behavior, PGlite, shutdown or container builds.
Those remain implementation and release gates.

B11-B16 complete the technical ownership, public package dependency,
runtime-specific adapter and Nest dependency injection decisions.

### B10: Docker image and Compose ownership, validated 2026-12-02

Select B10 option 3 with these targets. B09's startup and image-package
responsibilities stay selected; this supersedes its flat delivery paths.
B07 separately selects backend package grouping.

| Existing file or superseded target     | Selected location                                   | Responsibility                                                    |
| -------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| B09's `docker/<image>/` recipes        | `docker/images/<image>/`                            | Backend image projects and frontend delivery recipe               |
| `docker/Dockerfile` and build helper   | `docker/images/Dockerfile` and sibling build helper | Shared build stages and native runtime assembly                   |
| `application/frontend/nginx.prod.conf` | `docker/images/frontend-web/nginx.conf`             | Configuration included in the frontend image                      |
| `compose.yaml`                         | `docker/compose/development.yaml`                   | Complete local development definition                             |
| `compose.production.yaml`              | `docker/compose/production.yaml`                    | Complete production deployment definition                         |
| `docker/development/routes.yaml`       | `docker/compose/traefik/routes.development.yaml`    | Compose development routes                                        |
| `docker/production/routes.yaml`        | `docker/compose/traefik/routes.production.yaml`     | Compose production routes and TLS references                      |
| `docker/production/media.conf`         | `docker/compose/media/nginx.conf`                   | Media delivery configuration shared by development and production |

Move the supported Compose configuration under the existing `docker/media/`,
`docker/postgres/` and `docker/otel-collector/` components into the corresponding
`docker/compose/` component directories. These are deployment assets, not
application packages or custom-image requirements. Only real backend image
projects enter the workspace package graph. Keep test overrides owned by the
existing test harness, and Helm-owned templates under `charts/`. Preserve the
existing service behavior and one immutable frontend production image.

Move each file once and update all consumers in the same
structural revision: workspace globs, shared build stages, CI change routing,
Make commands, Compose selection, build contexts, watch/mount paths, test
overrides, release archives, documentation and relevant checks. Qualify path
resolution from the relocated definitions and from an extracted production
archive. Preserve explicit Compose project identity and persistent data when
changing invocation paths. Remove the emptied environment folders and
superseded definitions; keep one copy of shared configuration. Published
Compose delivery needs its definitions and referenced assets, while building
an image must not depend on deployment-specific Compose configuration.

### B11: Telemetry ownership and lifecycle, validated 2026-12-02

Select B11 option 2. Introduce the real `@pleey/backend-telemetry` package
with the existing implementation in Phase 01, using B07's `platform/` group.
Keep its typed options/configuration boundary separate from initialization,
and explicit public exports for SDK setup/lifecycle and the existing Nest
logger adapter. It must not import business modules, concrete runtime packages
or serving bootstrap. Keep SDK types and logging adapters outside business
domain/application code; B16 permits injection metadata, not telemetry SDK use.
Health/readiness checks, queue-demand queries and business-specific measurements
remain with their existing owners; this package owns diagnostic integration
and export, not those product or operational decisions.

Reuse the already selected OpenTelemetry dependencies and Nest logger
integration; this is an ownership decision. The common serving bootstrap
initializes telemetry before loading instrumented role modules, owns one SDK
lifecycle per process and coordinates shutdown. Independently composed roles
can consume the same technical package when they need it. Keep migration's
native output and narrow dependency scope; this does not require every command
to load telemetry or start another server. External export remains optional,
and collector availability must not become an application-readiness dependency.

The telemetry library must not own an independent process-exit policy. The
outer bootstrap handles termination and partial-startup cleanup, lets accepted
work settle under the selected lifecycle contract, and invokes native telemetry
shutdown before process exit within the shutdown budget. Preserve usable local
diagnostics and secret-safe failures. Qualify actual import ordering, one SDK
instance, disabled/unavailable export, startup failure and cleanup ordering
using the existing relevant tests and focused integration coverage. Do not copy
the implementation into each role or keep competing signal/exit handlers.

### B11 inspection and documentation evidence, 2026-12-02

The inspected Phase 01 source exports telemetry from `backend-shared` and
uses it from HTTP startup. Its `otel.config.ts` currently registers a SIGTERM
handler which shuts down the SDK and calls `process.exit(0)` independently of
the application's lifecycle. That ownership must be reconciled with B08/B09's
shared shutdown sequence. This is a source inspection, not a reproduced
shutdown-loss incident.

The official [OpenTelemetry Node SDK documentation](https://open-telemetry.github.io/opentelemetry-js/modules/_opentelemetry_sdk-node.html)
requires initialization before instrumented application modules load and
exposes an explicit SDK shutdown operation. Context7 confirmed these lifecycle
contracts in the upstream repository documentation. Its standalone signal
example does not establish a safe shutdown order for Pleey's composed roles.
Retain the existing [official Nest module audit](./0039-separate-management-and-game-runtimes-in-one-workspace.md#official-nest-module-audit)
and qualify repository integration; no new API migration or runtime test was
performed for this ownership proposal.

### B12: Capability package ownership, validated 2026-12-02

Select B12 option 2. Implement `@pleey/backend-capabilities` in
`application/backend/platform/capabilities/` with Phase 02. Reuse the OpenFeature
SDK, environment-variable provider, keys, defaults and startup-only evaluation
already selected in [ADR 0037](./0037-separate-product-capabilities-from-deployment-profiles.md#startup-configuration-with-openfeature).
This changes ownership only; it does not reopen capability policy or add a
flag service, Nest wrapper, live updates or another configuration source.

Keep the application capability port and immutable boolean snapshot available
through framework-free contract exports. Isolate the native provider adapter
and evaluation in infrastructure exports. Reuse the browser-safe shared
vocabulary for keys and public values where backend/frontend consumers need
the same types; the frontend must never import this backend package or carry
a second capability registry. Application use cases receive the capability
port and enforce availability; domain rules do not read deployment settings.

Use B06's shared input-reading helpers for explicit setting validation and
preserve the approved provider-key mapping at the capability configuration
boundary. Bootstrap resolves capabilities after provider readiness, then
composes only the selected modules, adapters, consumers and readiness checks.
Requests use the resolved snapshot, not per-request provider evaluation.
Extend the existing public configuration endpoint with its safe boolean
projection. Keep malformed settings, provider failure, disabled capabilities
and enabled-service outages distinct as required by ADR 0037.

No capability package is introduced in Phase 01. Phase 02 must qualify the
real disabled-service behavior and public projection; public exports alone
do not prove that SDK imports or optional clients are isolated correctly.

### B13: Ordinary-job infrastructure ownership, validated 2026-12-02

Select B13 option 2, introduced with the working pg-boss integration in
Phase 02. No empty job package is added in Phase 01, and the already approved
ordinary-job engine, native behavior and Nest module audit remain selected.

`@pleey/backend-jobs` owns reusable pg-boss client/configuration integration,
native resource lifecycle and the infrastructure-only adapters needed for
PostgreSQL/PGlite and caller-owned transactions. Its configuration exports do
not start clients or consumers. It does not import business modules or runtime
packages, choose business handlers, register process-exit policy or wrap
Temporal/Colyseus behind a general job/workflow abstraction.

Each business module retains its typed job input, application use case and
narrow effect/acceptance ports. Its infrastructure maps durable identifiers
and native queue data. When accepting work with a business change, that
module's atomic persistence adapter still owns the single transaction; shared
job integration enlists native insertion in that transaction. Do not send jobs
after a separate business commit or pass SDK/transaction types into core code.
No additional outbox relay, custom retry engine or universal queue API is added.

`@pleey/backend-worker` owns consumer adapters and composition: bind the
selected queues to those application handlers and apply configured concurrency
and resource budgets. HTTP/realtime producers reuse job infrastructure without
importing that runtime. Other consuming roles use the same infrastructure only
where the approved execution split requires it. Keep native scheduling, claims,
retries, expiry and shutdown, with one shared client/consumer lifecycle for a
colocated process and distinct budgets for separated processes.

Keep pg-boss's native schema ownership, the single PGlite database owner and
the stop-consumption/settle-work/close-database sequence. Extend the existing
transaction and lifecycle qualification on both providers; declaring packages
and ports alone does not establish atomicity or correct shutdown. Later media,
import and coordination-start handlers extend the selected queues and business
modules, without replacing the Phase 02 integration.

### B14: Business-module integration contracts, validated 2026-12-02

Select B14 option 2. A module owns its business rules and presents narrow
application operations/results for concrete consumers. Peer modules must not
import its private services, repositories, native entities or composition.
Use existing browser-safe shared identifiers/contracts where they already
have real shared consumers; do not move backend implementation into
`@pleey/domain` merely to make a dependency cycle disappear.

Use consumer-owned ports when dependency inversion is needed. Native
composition binds them to the providing module's public use case, with a thin
adapter only when contracts need translation. Keep every mapping in one
explicit owner and reuse its public composition across roles when needed.
Choose these edges against the complete package graph, not just individual
files. Do not copy rules, add a catch-all business-integration package, or use
an event/RPC bus to conceal circular imports. Platform packages remain free
of business-module dependencies.

Apply the following ownership to the inspected boundaries:

- Identity owns account creation; workspaces owns default organization/project
  provisioning. Registration delegates through an injected application contract
  instead of importing `DefaultWorkspaceService` from another module's domain.
  Preserve current behavior and failure visibility in Phase 01. Phase 02 binds
  the same workspace operation through the approved Better Auth integration
  without keeping a second credential implementation.
- Workspaces owns its dashboard application query and authorization. Keep a
  narrow read-only dashboard port/query adapter, separate from game-reassignment
  commands. Efficient aggregate reads across the shared physical schema are
  allowed in that infrastructure read model; do not add one remote call or
  repository wrapper per count merely to follow package boundaries. Expose
  immutable result data, not another module's mutable entities or private SDK.
- Commands affecting several business areas retain one explicit orchestration
  owner and the approved atomic persistence boundary. Splitting an interface
  does not justify separate commits or bypassing the owning business rules.
  Preserve authorization, failure behavior and P02-T transaction guarantees.

This governs collaboration inside one process. It does not allow HTTP code to
mutate a party owned by a different realtime process or replace native
Colyseus/pg-boss/Temporal boundaries with ordinary local calls. Qualify allowed
public edges and forbidden private/cyclic imports through the selected
architecture lint. Reuse relevant behavior tests for registration, provisioning,
dashboard access and project/game mutations after the boundary changes.

The 2026-12-02 source inspection found registration importing the organization
domain's `DefaultWorkspaceService`, and `WorkspaceGameManagementPort` combining
dashboard counts with game reassignment through a game-owned Prisma adapter.
These are concrete ownership issues to resolve in the source move, not evidence
that the current application has a reproduced runtime failure. No new library,
message broker, public product API or Nest decorator decision is selected here.

### B15: Runtime-specific adapter ownership, validated 2026-12-02

[ADR 0044](./0044-isolate-release-migrations-from-serving-code.md), validated
on 2026-12-05, supersedes the migration-command placement below with the
standalone `@pleey/upgrade` package. Historical converters and their adapters
belong there, including existing account/media conversions. Ordinary processing
and cleanup remain in their current module/worker boundaries. This refinement
does not move application processing into upgrade routines.

Select B15 option 2 with the following ownership. The paths are package
roots under `application/backend/`, introduced in their already selected
phases. Business rules, application handlers and effect contracts remain in
the owning business module; native SDK objects/errors stay in outer adapters.

| Owner                                  | Execution-specific code                                                                                                          | Introducing cutover                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `runtimes/http/`                       | HTTP/GraphQL delivery, DTO mapping and HTTP-specific authentication integration                                                  | Existing delivery in Phase 01; selected HTTP/auth replacements in Phase 02           |
| `runtimes/realtime/`                   | Colyseus rooms, native state projection, transport, presence/matchmaker integration and room-bound preparation activity adapters | Colyseus in Phase 02; distributed preparation in Phase 04                            |
| `runtimes/worker/`                     | Native pg-boss consumers, SMTP transport, Sharp/FFmpeg/FFprobe adapters and Temporal start-delivery client mapping               | Consumers/SMTP in Phase 02; heavy processing in Phase 03; start delivery in Phase 04 |
| `runtimes/coordination/`               | Native Temporal workflows, worker registration and coordination adapters                                                         | Phase 04                                                                             |
| `runtimes/fleet-control/`              | Compose/Kubernetes inventory, lifecycle and routing clients with their platform credentials                                      | Phase 04                                                                             |
| `runtimes/admin/`, `runtimes/migrate/` | Narrow command adapters and composition using their native tools                                                                 | Migration in Phase 01; administration in Phase 02                                    |

Within each runtime, incoming adapters belong in `src/presentation/`, outgoing
SDK adapters in `src/infrastructure/`, settings in `src/configuration/` and
provider wiring in `src/composition/`. Introduce only directories with real
code. Retain the native Temporal workflow bundle boundary instead of hiding
workflow execution behind a generic transport abstraction. A runtime has no
second copy of business domain/application behavior.

Business-module infrastructure remains the owner of reusable repositories,
queries, atomic persistence operations and integrations with real consumers
in several roles. For example, identity's shared Better Auth integration can
serve HTTP, realtime and administration; only HTTP-specific mounting belongs
to the HTTP runtime. Keep processing rules and port contracts in media/themes,
while worker adapters own their selected processing SDKs. Games retains import
validation/publication and the worker drives its application handler.

Use the already validated database, file-storage, telemetry, capabilities and
jobs platform owners where applicable. Do not put Colyseus or Temporal into
the generic pg-boss integration package. Reuse the same worker implementation
and image across its configured pools, and the same public role factories in
separate or colocated processes. Required SDKs may legitimately appear in
several consumers, such as Temporal clients and native activity workers; do
not create cross-runtime imports or duplicate business behavior to hide that.

Phase 01 preserves working Socket.IO, SMTP and synchronous media/theme
processing, including their required dependencies. Keep existing mail and
media adapters in their owning feature infrastructure until the approved
Phase 02/03 cutovers move or replace them. Do not add temporary runtime
wrappers just for the source reorganization. Each cutover moves the adapter,
its relevant tests and dependency declaration together, removes the old
owner, and updates image contents and native lifecycle qualification.

Extend the selected architecture rules to check these owners and public
contracts. Verify the actual packaged transitive dependencies: by Phase 03,
HTTP/realtime-only images must not inherit processing-only SDKs/binaries;
the bundle includes the dependencies of its available roles. Validate enabled
and disabled capability startup and resource settlement with existing focused
checks. Package names and lazy imports are insufficient evidence of isolation.

The 2026-12-02 source inspection found Nodemailer and Sharp declared by
`backend-shared`, with media/theme processors there and Socket.IO in HTTP.
These are retained current behaviors, not claims that the later role split
already exists. B15 assigns the already selected integrations without adding
a library. B16 separately governs Nest injection metadata in business classes.

### B16: Nest dependency injection boundary, validated 2026-12-02

Select B16 option 1: permit Nest constructor-injection metadata, including
`@Injectable()` and `@Inject()`, in backend `domain/` and `application/` classes.
This explicitly supersedes P02-A's 2026-11-30 requirement to remove those
decorators and use factory providers for every core class. It refines
[ADR 0002](./0002-use-clean-architecture-with-strict-boundaries.md)'s backend
framework-independence rule; the other Clean Architecture boundaries remain.

- Constructors still depend on narrow ports, collaborators and typed values.
  Keep contract interfaces, commands, results and error data free of native
  transport/database/SDK types. Introduce interfaces for concrete substitutable
  collaborators or external effects, not automatically for every class.
- Keep Nest modules, provider bindings and runtime assembly in outer
  composition. Native class providers and port/token bindings are the normal
  route; retain `useFactory` where configuration or construction actually needs
  it. Do not replace working factories just to make every class decorated, or
  introduce another DI container, registration framework or service locator.
- Injection metadata does not permit controllers, GraphQL/validation
  decorators, framework exceptions, container lookups, platform clients,
  database access or environment reads in the core. Infrastructure implements
  the ports and owns native side effects; presentation validates/maps transport
  input and converts business errors to protocol responses.
- Reuse public provider composition across roles where needed. Preserve
  provider scope, collaborator identity, resource ownership and lifecycle.
  Constructing a business service must not start another database client,
  consumer or telemetry instance. Keep B14's acyclic package graph; decorators
  do not justify `forwardRef` cycles or private peer-service imports.
- Apply the allowance in Phase 01 and retain it throughout later phases.
  Phase 02 replaces the approved identity/database/game integrations without
  a separate decorator-removal migration or temporary factory-only copies of
  classes that the cutover deletes. Plain classes remain valid where useful.
- Enforce the distinction with the existing Biome and dependency-cruiser
  checks: allow named Nest injection metadata without allowing arbitrary
  `@nestjs/common` symbols or other SDK imports in the core. Namespace imports,
  aliases and reexports must not bypass the boundary. Keep shared browser
  contracts in `@pleey/domain` free of Nest and other server dependencies.
- Reuse direct construction in business tests and existing Nest composition
  checks. Validate actual wiring, scopes and lifecycle where those change;
  decorator presence alone requires no new behavior test.

This reduces mandatory factory wiring and keeps the existing injection style.
The accepted cost is an explicit Nest dependency in backend business classes;
the core is no longer described as fully framework-free. Direct unit testing
remains possible, and this choice makes no performance or image-size promise.

### B16 supporting evidence, 2026-12-02

The official [custom-provider documentation](https://docs.nestjs.com/fundamentals/custom-providers)
describes standard decorated class providers and explicit port/token bindings.
Its factory-provider section describes resolving `inject` dependencies and
registering the value returned by `useFactory`; Context7 confirmed that
alternative's native API. Nest's
[testing documentation](https://docs.nestjs.com/fundamentals/testing#unit-testing)
also demonstrates direct class construction without a test container.

Source inspection found `RegisterUserUseCase` and `DefaultWorkspaceService`
using Nest injection decorators. The inspected core's production Nest imports
were `Inject` and `Injectable` from `@nestjs/common`. The existing registration
tests instantiate the decorated use case directly. `RuntimeConfigurationModule` already uses a
native factory to construct the plain `GetPublicRuntimeConfigurationUseCase`.
This is documentation and source evidence, not a new executed runtime test;
real provider/lifecycle qualification remains part of implementation.

### B17: Existing backend primitives, validated 2026-12-02

The implementation import inventory found three existing shared concerns with
consumers across the six business modules: backend domain errors and their
identifier-error adapters, generic identifier parsing adapters, and pagination
normalization. They currently live in `backend-shared`. They are not database
clients, configuration, telemetry or serving bootstrap. Assigning them to one
business module creates unrelated dependencies; copying them duplicates policy.
The frontend has a distinct error representation, and browser-sharing rules
forbid moving backend-only implementation into `@pleey/domain` just to break a
cycle. Preserve those existing semantics during this structural change.

Select one small `@pleey/backend-primitives` package at
`application/backend/platform/primitives/`, introduced in Phase 01 with only
these existing helpers and their focused tests. Expose explicit `./errors`,
`./identifiers` and `./pagination` entry points. It may depend on the existing
browser-safe contracts and B16-permitted Nest injection metadata, but never
on business modules, concrete runtimes or other platform services. It owns no
feature entities, permissions, repositories, credentials, clients, environment
access or generic integration registry. Do not make it the replacement home
for unrelated remnants of `backend-shared`.

The alternatives are duplicating the helpers in each feature or expanding the
browser-shared contract package with backend-only behavior. The proposed
package adds one real workspace/build boundary while retaining one helper
implementation and an acyclic graph. This is a package-ownership decision,
not a new library or a rewrite of the helpers. B01-B16 remain validated.

Phase 02 implementation clarification (2026-12-03): keep technical failures
separate from translated business rejection. `OperationalError` in the same
`./errors` entry point describes infrastructure uncertainty, including an
unsettled write or failed worker publication. It carries no domain error code
or user-facing message. Transport adapters map that uncertainty without
claiming the operation failed or inventing a business rule. No SDK types or
resource lifecycle enter this primitive package.

### B18: Source roots and shared domain naming, validated 2026-12-02

The owner requested `application/backend/src/{modules,platform,runtimes}` and
renamed the browser-safe `@pleey/domain` package root from `application/shared/`
to `application/domain/`. These path choices supersede B07's original physical
locations; package names, ownership and dependency directions stay as selected.
`application/backend/` and its `src/` directory remain grouping directories,
without a package manifest or an aggregate build. Each leaf package keeps its
own manifest, source and build output.

The existing `shared/primitives` entry point combines pagination contracts with
permission results. Replace it with two explicit modules, `pagination/index.ts`
and `permissions/index.ts`, with all domain source under
`application/domain/src/`. The owner validated this split on 2026-12-02.
Consumers use `@pleey/domain/pagination` and `@pleey/domain/permissions`.
Keep the existing contracts and deterministic decoder unchanged. Remove the
old `shared/primitives` entry point and imports; add no compatibility barrel.

This changes paths within one domain package, not its eligibility rules or
ownership. Backend-only error handling, identifier adapters and pagination
normalization remain in B17's separate `@pleey/backend-primitives` package.

Relocation must update workspace discovery, exports and imports, package-relative
tooling paths, architecture rules and fixtures, Docker and Compose inputs,
generated documentation and maintained guides together. Existing behavior and
database migration bytes must remain unchanged. Preserve one implementation
commit in PR #616 and qualify its new source revision before adoption.

## Phase 01 implementation evidence before B18, 2026-12-02

PR #616 implements the selected Phase 01 leaf packages, public integration
contracts, configuration ownership, common serving bootstrap and image/Compose
locations. It retains the current Prisma, Passport/JWT and Socket.IO behavior.
Future capability, job, file-storage and distributed-runtime packages are not
created before their planned cutovers.

Before B18, local verification of the initial structure covered the complete workspace build,
package typechecks and guards, the resolved dependency graph, architecture
fixtures, database-backed backend suites, frontend suites, native AMD64 image
dependencies, all 22 production browser journeys and localized guide capture.
The twelve native media-toolchain integration cases were skipped in the local
workspace test image; the CI workspace installs FFmpeg and runs those cases.
The existing signed-media development probe also passed after relocation.

Architecture fixtures exercise private imports, declared dependencies, cycles
between packages with individually acyclic source files, and attempts to bypass
B16 through aliases, namespaces or reexports. New lifecycle cases cover startup
failure, termination while waiting for the schema, and cleanup ownership. The
real browser harness now asserts successful backend process exit after use;
this exposed and fixed retained Socket.IO reconnect timers through Nest's native
destruction hook. The focused gateway suite passed in 1.13 seconds and the
repository tooling suite in 3.69 seconds; the full browser suite took 40.6 seconds
on the local qualification host.

The PR tracks current CI evidence for native ARM64, both image scan platforms,
Kubernetes lifecycle/recovery and immutable artifact promotion. Earlier green
CI from the previous source layout is historical evidence, not qualification
of this revision. The [final Phase 01 run](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/46987417514) passed before the merge.

## Consequences

### Positive

The selected feature-first organization makes related backend behavior easier
to find and review. Clean Architecture remains a dependency rule inside each
feature, rather than relying on top-level directory names.

### Negative

Source paths, public exports, linter rules and affected documentation require a
coordinated update. Grouping by feature does not automatically prevent unwanted
dependencies or guarantee small runtime artifacts. Backend business classes
may depend on Nest injection metadata under B16; framework independence is
retained for their plain contracts, not claimed for every implementation class.

### Follow-Up

- Qualify and merge the Phase 01 implementation in PR #616.
- Introduce B05/B12/B13 and the later B15 integrations at their scheduled phase cutovers, without empty packages or temporary adapters.
- Keep the validated module boundaries and dependency graph enforced as later phases extend the codebase.
