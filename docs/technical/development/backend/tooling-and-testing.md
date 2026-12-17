# Backend Tooling and Testing

## Commands and migrations

Run root workspace commands from the repository root. Filter a business module, platform package or runtime with
`pnpm --filter @pleey/backend-identity`, `@pleey/backend-database` or `@pleey/backend-http`.
Image entrypoints use `@pleey/image-backend-http` and `@pleey/image-upgrade`.
`make setup` builds and starts the development services, waits for the dedicated
upgrade task and healthy application, then seeds the isolated development database.

PostgreSQL uses `DATABASE_URL` (or `DATABASE_URL_FILE`). The database package owns
the current Drizzle schema and client. `@pleey/upgrade` owns reviewed SQL,
migration snapshots and native generation configuration.
`make upgrade` runs the dedicated native deployment task. Failed deployment never
authorizes editing migration checksums or marking an unverified migration applied.
See [recovery](../../deployment/recovery.md).

Set `PLEEY_TEST_DATABASE_URL` to a disposable PostgreSQL server for real database
and pg-boss integration tests. Fixtures create separate databases and remove them
on completion. The test role needs database-creation permission. Never point it
at a production installation. In-memory PGlite cases exercise adapter contracts;
they do not qualify persistent PGlite for production. Party ownership, command
settlement and lifecycle integration run against PostgreSQL, rather than duplicating
those expensive scenarios on an unsupported deployment provider. On Linux, run
`./scripts/with-test-distributed.sh pnpm test:ci` for isolated PostgreSQL, Valkey,
Temporal and validated TLS routing. The fixture reuses the native production
Temporal setup, exposes test services on loopback and removes its own resources.
It requires Docker Compose and OpenSSL. CI combines it with the existing storage
fixture, then runs the 200-player and both 50-party load profiles with
`PLEEY_RUN_LOAD_TESTS=true`. Failure logs remain under `.cache/distributed-tests/`;
never treat these synthetic service credentials or databases as installation data.

The seed command requires `PLEEY_ALLOW_DEVELOPMENT_SEED=true` and a non-production
environment. `make seed` supplies this explicit development opt-in. Reruns preserve
existing credentials, sessions and party progression. Production account setup
uses the [admin image](./administration.md).

## Lint pipeline

`pnpm lint:ci` runs dependency-cruiser, computed-loader checks, shared contracts,
package guards, TypeScript and Biome. `pnpm --filter @pleey/backend-http lint:guards`
includes GraphQL resolver delegation. Fixture tests exercise real import resolution,
including public exports, type imports, cycles, aliases and invalid layer edges.
Production builds generate declarations; test typechecking does not publish test
helper declarations or expose private types through runtime packages.

## OpenTelemetry

Use the backend's declared Node.js engine and the development prerequisites in the
[development reference](../index.md). Containers and CI use the [shared Dockerfile](../../../../docker/images/Dockerfile).

Telemetry initializes before application imports. Use `@opentelemetry/api` for
logging, tracing, and metrics contracts, and public package entrypoints for SDK
implementations. NodeSDK owns the configured providers and flushes them during
shutdown; application loggers use its registered Logs provider.

The application explicitly configures signal exporters from its
[runtime settings](./operations.md#runtime-configuration). Without an OTLP endpoint,
exporters are disabled unless console exporters are enabled. If the collector is
unreachable at startup, the same console fallback setting applies. Console
exporters cover logs and metrics; traces require an OTLP endpoint. SDK default
exporters do not override these choices. Console log mirroring remains separate.

## Translation watcher

The [workspace configuration](../../../../pnpm-workspace.yaml) scopes a Chokidar override to `nestjs-i18n`. See [ADR 0015](../../architecture/adr/0015-use-chokidar-5-for-translation-watching.md). The loader integration test covers directory watching, translation reloads and shutdown.

## Testing Conventions

Unit tests are colocated with source (`*.spec.ts`). Integration tests are colocated as `*.int.spec.ts`; cross-module HTTP integration tests live in the HTTP runtime.

- Follow arrange-act-assert.
- For backend error assertions, prefer `await expect(...).rejects.toThrow(ERROR_CODE)` so the same logic is not executed twice.
- Keep Arrange explicit inside each test when practical; avoid hidden setup that makes failures harder to trace.

Follow the shared [test writing rules](../index.md#test-writing-rules). Cross-package
factories belong to the owning package's `src/test-utils/` and are exposed only
through its test-only `./testing` export.

Test business decisions with controlled facts in policy unit tests. Use native
integration tests for locked rechecks, transaction rollback, receipt replay and
publication isolation. When retiring an implementation, preserve each supported
behavior from its tests at the cheapest reliable layer. A total test count does
not establish that those behaviors remain covered.

The HTTP composition fixture uses the disposable PostgreSQL server when
`PLEEY_TEST_DATABASE_URL` is set and in-memory PGlite otherwise. Database/queue
migration and Nest startup run in a bounded suite hook, separately from the HTTP
assertion timeout, with teardown registered even if startup fails.

For capabilities, use `createStartupCapabilitiesFixture` from
`@pleey/backend-capabilities/testing`. Every capability defaults to disabled;
override the values needed by the scenario. It returns a real immutable
`StartupCapabilities`, so tests still exercise capability rejection behavior.

```ts
import { createStartupCapabilitiesFixture } from "@pleey/backend-capabilities/testing";
import { Capability } from "@pleey/domain/capabilities";

const capabilities = createStartupCapabilitiesFixture({
  [Capability.MEDIA]: true,
});
```

Run `pnpm --filter @pleey/e2e test:contracts` for the cross-application import
examples. It uses explicit testing exports to validate supported translations and
formats with the backend mapper. Production exports exclude those helpers.

## Release upgrade code

The standalone `application/upgrade/` package owns historical SQL, provenance,
conversions and their tests. Generate a schema change with
`pnpm --filter @pleey/upgrade db:generate`; review the SQL and regenerate the
current database contract with `node scripts/generate-database-contract.mjs`.
The latter also exports the current test schema through native Drizzle tooling.
Published SQL bytes remain immutable. Serving packages carry only the generated
schema/checksum contract, and current fixtures create only the current schema.
See [the upgrade boundary](../index.md#release-upgrade-code) for dependency rules.
