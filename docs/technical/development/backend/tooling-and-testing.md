# Backend Tooling and Testing

## Commands and migrations

Run root workspace commands from the repository root. Filter a business module, platform package or runtime with
`pnpm --filter @pleey/backend-identity`, `@pleey/backend-database` or `@pleey/backend-http`.
Image entrypoints use `@pleey/image-backend-http` and `@pleey/image-backend-migrate`.
`make setup` builds and starts the development services, waits for the dedicated
migration task and healthy application, then seeds the isolated development database.

Prisma reads `DATABASE_URL` (or its `_FILE` form). `SHADOW_DATABASE_URL` is optional
for development migration authoring. `make migrate` runs native strict deployment;
failed migrations require inspecting the database and an explicit native Prisma
resolution. No command guesses that an unverified migration is already applied.
See [recovery](../../deployment/recovery.md).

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

The backend scopes a Chokidar 5.0.0 override to `nestjs-i18n`; see [ADR 0015](../../architecture/adr/0015-use-chokidar-5-for-translation-watching.md). Translation watching uses directory paths and is covered by the loader integration test.

## Testing Conventions

Unit tests are colocated with source (`*.spec.ts`). Integration tests are colocated as `*.int.spec.ts`; cross-module HTTP integration tests live in the HTTP runtime.

- Follow arrange-act-assert.
- For backend error assertions, prefer `await expect(...).rejects.toThrow(ERROR_CODE)` so the same logic is not executed twice.
- Keep Arrange explicit inside each test when practical; avoid hidden setup that makes failures harder to trace.

Run `pnpm --filter @pleey/e2e test:contracts` for the cross-application import
examples. It uses explicit testing exports to validate supported translations and
formats with the backend mapper. Production exports exclude those helpers.
