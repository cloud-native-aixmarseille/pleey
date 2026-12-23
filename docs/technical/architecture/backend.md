# Backend Reference

The backend uses sibling packages grouped by ownership. Each leaf package owns
its manifest, source, tests and build output. Grouping directories have no
manifest or runtime source.

The [business rule ownership contract](../development/index.md#business-rule-ownership)
applies to every module and role. Database adapters and native callbacks evaluate
core decisions against locked facts; they do not define product behavior.

```text
application/backend/src/
  modules/
    identity/       # Accounts, sessions, guests, recovery and CAPTCHA
    workspaces/     # Organizations, membership, projects and dashboard access
    games/          # Quiz/prediction content, editing, import parsing and catalog
    parties/        # Party lifecycle, participation, host/player behavior and history
    media/          # Processing submissions, authorized delivery and cleanup rules
    themes/         # Theme documents, selection, permissions and persistence
  platform/
    bootstrap/      # Serving-process startup, schema readiness and shutdown
    configuration/  # Raw environment and secret-file reading, common validation
    database/       # Current Drizzle schema, PostgreSQL pools and readiness contract
    file-storage/   # OpenDAL providers, file references and durable staging
    capabilities/   # Startup OpenFeature evaluation and immutable capability contracts
    jobs/           # Native pg-boss provider, transactions and queue lifecycle
    primitives/     # Backend errors, identifier adapters and pagination helpers
    telemetry/      # OpenTelemetry SDK lifecycle and Nest logger integration
  runtimes/
    http/           # NodeAdapter, GraphQL, native auth endpoints and management APIs
    realtime/       # Colyseus rooms, native state views and lifecycle adapters
    worker/         # Ordinary pg-boss consumers, SMTP and native media processors
    coordination/   # Native Temporal workflows and fleet activity adapters
    fleet-control/  # Platform inventory, exact-worker lifecycle calls and routes
    admin/          # Authenticated account commands and trusted recovery entrypoints
```

Package names follow `@pleey/backend-<leaf>`. Browser-safe business contracts
remain in `@pleey/domain`, with source under `application/domain/src/`. Better Auth
owns accounts and sessions; Colyseus owns live connections and state delivery.
PostgreSQL is the production persistence provider. PGlite is used only for
in-memory test fixtures. Imports and media processing use durable pg-boss jobs
with authorized submission receipts and bounded worker pools.
See [ADR 0042](./adr/0042-review-backend-feature-and-runtime-boundaries.md) for
the accepted ownership decisions.

## Business modules and public boundaries

The [release upgrade boundary](./adr/0044-isolate-release-migrations-from-serving-code.md)
assigns historical SQL, conversions and their fixtures to the standalone
`@pleey/upgrade` package at `application/upgrade/`, outside the backend tree.
Keep historical conversion out of backend modules/workers; follow the
[coding rule](../development/index.md#release-upgrade-code) for ownership,
dependency enforcement and tests. The current schema/client/readiness package
remains in the backend.

Within a module, `domain/` holds business rules and ports, `application/` holds
use cases, and `infrastructure/` implements database and external-service
adapters. Transport adapters live in the runtime that serves them.

Peer modules use narrow `./api` operations and immutable `./contracts` results.
Native adapters and composition may also use explicit `./persistence`
transaction participants and their Nest registration modules. These exports do
not expose an owner's general repository or mutable entities. Private source
paths remain forbidden. Broader `./domain`, `./application` and
`./infrastructure` exports support explicit runtime composition and tests.
Consumer-owned ports invert dependencies when a direct import would create a
cycle. For example, identity injects default-workspace provisioning; HTTP
composition binds that port to workspaces' public application operation.

Use native transactions inside the owning persistence adapter. A shared physical
schema permits efficient infrastructure read models across tables. Each module
owns its mutations; atomic cross-owner effects use narrow public persistence
operations implemented by those owners. Follow
[business module ownership](../development/index.md#business-module-ownership).
A shared schema does not
permit bypassing business authorization or scattering a command across unrelated
commits. The dedicated dashboard reader is a read model, separate from workspace
game-reassignment commands.

Persistence adapters read fresh facts under their transaction locks, invoke domain
policies, then commit the decided effects and receipts together. Host round
replacement/scoring, timer completion, crash recovery, identity-transfer consent
and guest-retirement eligibility belong to these policies. SQL may narrow cleanup
candidates, but the policy authorizes retirement again under the identity lock.
The projection-refresh use case uses the same completion policy as persistence;
Colyseus handles clocks and publication after the transaction commits.

## Use cases and dependency injection

Use a single-responsibility class with one `execute()` entrypoint. Domain and
application classes may use Nest `@Injectable()` and `@Inject()` metadata. Keep
framework exceptions, container lookups, transport decorators and SDK clients in
outer layers. Browser-shared contracts stay independent of Nest.

Ports may use an interface plus a symbol or an abstract class as the injection
token. Bind the concrete adapter in the runtime's `composition/` directory,
using native Nest providers. Keep providers that own resources in one module;
consumers import that module instead of constructing a second client.

GraphQL operations delegate behavior to use-case `execute()` methods. See the
[resolver rules](../development/backend/application-patterns.md#writing-resolvers).
Domain errors represent confirmed business rejection; presentation maps their
codes to translated responses. Infrastructure uses `OperationalError` for a
technical failure whose outcome may be unsettled. Never classify a database or
connection failure as proof that a command did not commit. The client reconciles
uncertain commands through the same durable command identifier.

## Configuration and translation assets

Only `platform/configuration/src/` reads raw environment variables in backend
runtime code. Module-owned configuration readers turn those values into typed
options. HTTP's configuration reader assembles the settings for its active modules
and owns HTTP-specific validation. Configuration readers do not start clients.
See [runtime settings](../development/backend/operations.md#runtime-configuration).

Business modules own their translation namespaces under `src/i18n/`; common
backend messages belong to primitives. The HTTP build assembles these declared
assets into `dist/i18n/`, rejects namespace collisions and supplies one native
`nestjs-i18n` loader. Generated files are not a second source of translations.

## Process composition and images

Private entrypoint packages under `docker/images/backend-<role>/` supply literal
lazy runtime factories to `@pleey/backend-bootstrap`. HTTP, realtime and worker
images select one role each. `backend-bundle` reuses all three factories in one
Nest application with one shared database pool. `PLEEY_RUNTIME_ROLES`, when set,
may select only roles packaged in that image. Application packages never select
a deployment profile or import image entrypoints.

Bootstrap validates settings before I/O, initializes telemetry, verifies the
committed schema and starts enabled resources through native lifecycle hooks.
It owns termination signals, partial-startup cleanup and the shutdown budget.
It stops the application and its consumers before flushing telemetry. Constructors
and module registration perform no I/O. Telemetry has no separate exit policy.

The `upgrade` image runs schema deployment, account/media conversion and native
queue initialization before setting the installation's data-ready marker. It starts
no HTTP listeners or ordinary consumers. The admin image starts only its bounded
authentication/database context. Development seed code is excluded from deployed
production packages.

With distributed parties disabled, one realtime process owns many parties.
Enabling distribution adds native Colyseus/Valkey discovery, a Temporal
coordination runtime and one fleet-control runtime. Each role has its own image
and resource budget. Only fleet-control receives platform credentials; realtime
processes expose their lifecycle endpoint on loopback for exact-worker access.
Ordinary pg-boss workers retain email, imports, media and cleanup, with a separate
short consumer pool delivering accepted coordination starts to Temporal.

Each party's canonical PostgreSQL ownership record fences writes. Per-party
bounded command lanes order effects and receipts; accepted answers may share one
bounded transaction and publication follows commit. Planned handover prepares a
private successor, transfers authority, settles the source and reconnects eligible
controllers before resumption. A crash reconstructs committed parties, excludes
an interrupted open round from scoring and waits for the host to continue.
Business lifecycle policies remain in parties; native controllers own placement,
platform counts and version retirement. See [distributed lifecycle](./adr/0035-operate-game-workers-with-safe-drain-and-recovery.md).

The fleet's existing inspection reports native room demand against configured
worker budgets. The pressure-relief use case requires sustained complete
observations and a destination with headroom before requesting one optional
handover. It reuses the same transfer record, delivery and workflow. Drains and
recovery take priority; controller restart restarts pressure stabilization.
Readiness acknowledgements share the bounded command lane and a transaction
that validates current sessions, membership, controllers and ownership. Capacity
checks include joining clients and prepared rooms. Cutover refreshes the
successor reservation before transferring authority.

When lifecycle transactions require worker inventory, they lock it before
ownership and transfer rows.
Worker and drain identities are immutable: use PostgreSQL `FOR NO KEY UPDATE`
when protecting their mutable state. This still conflicts with state writers and
placement's `FOR SHARE`, while allowing native foreign-key checks from party-local
settlement. Acquiring `FOR UPDATE` on these parent records can deadlock with a
transfer that already holds its own row. Never hold database locks across
platform or workflow network calls.

The shared Dockerfile and frontend web-server configuration live under
`docker/images/`. Compose descriptors and mounted service configuration live
under `docker/compose/`. Images select dependencies and process entrypoints;
application packages do not import deployment recipes.

## Enforcement and verification

Run `pnpm lint:architecture` for public imports, declared dependencies, explicit
package dependency directions, file cycles and computed module loading. The
package dependency order also rejects cycles that span otherwise acyclic files.
Biome enforces layer restrictions and the injection-metadata allowance. Package
guards check module exports, naming, domain errors, pagination and resolver
boundaries. Tests use only explicit testing exports for cross-package fixtures.

Run `pnpm lint:ci`, `pnpm test:ci` and `pnpm build` from the workspace root.
See [backend tooling and tests](../development/backend/tooling-and-testing.md)
for database prerequisites and focused commands.
