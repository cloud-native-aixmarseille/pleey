---
name: "Pleey Backend NestJS Rules"
description: "Use when working on Pleey backend NestJS, Drizzle, GraphQL, Colyseus, or Vitest files under application/backend."
applyTo: "application/backend/**/*.{ts,js,mts,cts}"
---

# Pleey backend NestJS rules

Use `docs/technical/architecture/backend.md` and `docs/technical/development/backend/index.md` for the full backend design. This file only captures non-obvious backend rules that should load automatically.

- Follow [ADR 0042 B16](../../../docs/technical/architecture/adr/0042-review-backend-feature-and-runtime-boundaries.md#b16-nest-dependency-injection-boundary-validated-2026-12-02): backend domain/application classes may use Nest injection decorators. Keep plain contracts and shared browser code framework-free; transport, database and other SDK behavior stays in adapters. This permission does not include framework exceptions, container lookups or transport/validation decorators.
- GraphQL resolvers must call use-case `execute()` methods for application behavior. Follow the [resolver boundary rules](../../../docs/technical/development/backend/application-patterns.md#writing-resolvers), including allowed transport helpers; `pnpm --filter @pleey/backend-http lint:guards` enforces the boundary. Keep controllers and gateways thin as well.
- Throw `Error(ErrorCode.VALUE)` from domain and application layers because transport code is responsible for mapping domain failures to framework responses.
- Read `process.env` only from `application/backend/src/platform/configuration/src/` because runtime configuration must be normalized once and then injected.
- Bind runtime collaborators through native Nest class providers and port/token bindings in composition. Use factories when construction needs them; do not require a factory for every business class or remove permitted injection decorators. Business unit tests may construct classes directly with controlled dependencies.
- Validate GraphQL, HTTP, and WebSocket input at transport boundaries because missing DTO validation is a common source of production bugs.
- Select only the required Drizzle columns and batch nested reads because GraphQL overfetching and N+1 queries are easy to introduce.
- Use Vitest for backend tests because the repository test stack and examples assume it.
- Apply the [release upgrade boundary](../../../docs/technical/development/index.md#release-upgrade-code) when persistence changes. Historical converters and old-format readers belong to the standalone upgrade cutover, not backend business modules or ordinary worker composition; current schema/client and business behavior stay here.

Preferred pattern:

```ts
throw new Error(GameErrorCode.GAME_NOT_FOUND);
```

Avoid throwing framework exceptions from domain or application code.
