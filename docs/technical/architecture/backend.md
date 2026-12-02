# Backend Reference

The backend uses sibling packages grouped by ownership. Each leaf package owns
its manifest, source, tests and build output. Grouping directories have no
manifest or runtime source.

```text
application/backend/src/
  modules/
    identity/       # Accounts, sessions, guests, recovery and CAPTCHA
    workspaces/     # Organizations, membership, projects and dashboard access
    games/          # Quiz/prediction content, editing, import parsing and catalog
    parties/        # Party lifecycle, participation, host/player behavior and history
    media/          # Upload processing, storage adapters, delivery grants and cleanup
    themes/         # Theme documents, selection, permissions and persistence
  platform/
    bootstrap/      # Serving-process startup, schema readiness and shutdown
    configuration/  # Raw environment and secret-file reading, common validation
    database/       # Prisma client, connection lifecycle and migration history
    primitives/     # Backend errors, identifier adapters and pagination helpers
    telemetry/      # OpenTelemetry SDK lifecycle and Nest logger integration
  runtimes/
    http/           # HTTP, GraphQL and current Socket.IO adapters and composition
    migrate/        # Native Prisma migration command and development seed
```

Package names follow `@pleey/backend-<leaf>`. Browser-safe business contracts
remain in `@pleey/domain`, with source under `application/domain/src/`. Prisma, Passport/JWT,
Socket.IO and synchronous media processing remain the current implementation;
the coordinated replacements belong to the subsequent implementation phases.
See [ADR 0042](./adr/0042-review-backend-feature-and-runtime-boundaries.md) for
the accepted ownership decisions.

## Business modules and public boundaries

Within a module, `domain/` holds business rules and ports, `application/` holds
use cases, and `infrastructure/` implements database and external-service
adapters. Transport adapters live in the runtime that serves them.

Peer modules use narrow `./api` operations and immutable `./contracts` results.
They cannot import another module's repositories, mutable entities, composition
or private source paths. Broader `./domain`, `./application` and
`./infrastructure` exports support explicit runtime composition and tests.
Consumer-owned ports invert dependencies when a direct import would create a
cycle. For example, identity injects default-workspace provisioning; HTTP
composition binds that port to workspaces' public application operation.

Use native transactions inside the owning persistence adapter. A shared physical
schema permits efficient infrastructure queries across tables. It does not
permit bypassing business authorization or scattering a command across unrelated
commits. The dedicated dashboard reader is a read model, separate from workspace
game-reassignment commands.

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
Domain errors retain their code and context; presentation maps them to HTTP or
GraphQL responses and translated messages.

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

`docker/images/backend-http/` is the private image entrypoint package. It validates
HTTP configuration and passes a literal lazy runtime factory to
`@pleey/backend-bootstrap`. Bootstrap initializes telemetry, verifies the
committed database schema, loads the HTTP runtime, creates one native Nest
application and opens its listener. The HTTP image currently supports the `http`
role only; `PLEEY_RUNTIME_ROLES`, when supplied, must select that role.

Bootstrap owns termination signals and the shutdown budget. It closes the
application before flushing telemetry, including after failed startup. Resource
acquisition belongs in native lifecycle hooks, not constructors. Telemetry has
no independent signal handler or process-exit policy.

`docker/images/backend-migrate/` runs the separate native migration command. It
loads database/configuration dependencies without starting HTTP, business
modules or telemetry. Development seed code stays with this runtime.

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
