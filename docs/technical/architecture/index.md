# Architecture Reference

## Overview

Pleey is a real-time interactive game platform (quiz, prediction) with a host/player model. Its pnpm workspace contains sibling backend packages under `application/backend/src/`, the web frontend at `application/frontend/`, the shared domain library at `application/domain/`, end-to-end tests at `e2e/`, and CI tooling. The backend grouping directory is not a package. See the [backend package map](./backend.md) for source and runtime ownership.

All architecture, technology, and design choices must start with an ADR. See [ADR Index](./adr/index.md) before proposing or implementing any structural change.

Release transitions follow the validated
[standalone upgrade boundary](./adr/0044-isolate-release-migrations-from-serving-code.md):
`@pleey/upgrade` at `application/upgrade/` owns historical conversions,
while the product uses current representations. Architecture lint and image
checks keep upgrade code out of serving packages and artifacts.

Both apps follow **Clean Architecture**. Biome rules and shared GritQL plugins enforce source conventions; dependency-cruiser enforces the resolved package/layer graph, including public exports and cycles. `pnpm lint:ci` runs these checks together.

### Dependency Rule

```text
domain ← application ← infrastructure
                      ← presentation
                      ← app (composition root)
```

Inner layers never import outer layers. The `app/` layer is the composition root that wires everything together.

### Layer Responsibilities

| Layer              | Owns                                                         | Never imports                                  |
| ------------------ | ------------------------------------------------------------ | ---------------------------------------------- |
| **domain**         | Entities, value objects, enums, error codes, port interfaces | application, infrastructure, presentation, app |
| **application**    | Use-cases, DTOs, application ports, facades                  | infrastructure, presentation, app              |
| **infrastructure** | Adapters (DB, GraphQL, storage, i18n, routing, UI)           | —                                              |
| **presentation**   | Resolvers, controllers, screens, routes, UI components       | infrastructure, app                            |
| **app**            | Composition root, DI wiring, config, bootstrap               | — (wires everything)                           |

### Domain Subdomains

| Subdomain               | Description                                                 |
| ----------------------- | ----------------------------------------------------------- |
| `identity`              | Users, guests, auth sessions, avatars                       |
| `organization`          | Multi-tenant organizations, members, roles                  |
| `project`               | Projects within organizations, game ownership               |
| `game/management`       | Game CRUD, catalog                                          |
| `game/party`            | Party (game session instance) lifecycle — host/player split |
| `game/types/quiz`       | Quiz-specific rules, questions, answers                     |
| `game/types/prediction` | Prediction-specific rules, prompts, options                 |
| `game-session`          | Live runtime: lobby, stages, scoring                        |
| `shared`                | Cross-cutting value objects, permissions                    |

### Ports & Adapters

Domain and application layers define **ports** (interfaces + DI tokens). Infrastructure provides **adapters** (concrete implementations). Binding happens in the composition root.

- **Backend**: Ports use `Symbol` tokens or `abstract class` as NestJS provider tokens. Bound in `runtimes/http/src/composition/modules/` via `{ provide: TOKEN, useExisting: Adapter }`.
- **Frontend**: Application ports use Inversify `Symbol` service identifiers defined in `application/*/ports/`. Bound in `app/composition/container-modules/`.

### Error Handling Strategy

Domain/application layers use domain error classes or `createDomainError` with enum codes, following [domain error handling](../development/backend/application-patterns.md#error-handling). Transport-level filters/mappers translate these to HTTP status codes and localized messages. No framework exceptions leak into domain or application.

### Boundary Enforcement

Enforce [business rule ownership](../development/index.md#business-rule-ownership): core policies decide product behavior; adapters gather facts and apply decisions under their native transaction locks. Review decision ownership as well as import direction.

Biome `noRestrictedImports` overrides, app-local GritQL plugins under `application/backend/biome/plugins/` and `application/frontend/biome/plugins/`, plus targeted custom scripts:

- `scripts/check-naming.mjs` — enforces naming conventions for exports

## Architecture Decision Records

Architecture Decision Records are mandatory for architecture, technology, and design choices.

- ADR workflow and registry: [ADR Index](./adr/index.md)
- ADR authoring template: [ADR Template](./adr/template.md)
- Owner-validated modernization (ADRs 0028-0039): [Decisions and implementation phases](../plans/0027-0036-architecture-modernization/index.md)

### Tech Stack Summary

Exact supported versions belong to the [database manifest](../../../application/backend/src/platform/database/package.json), [HTTP manifest](../../../application/backend/src/runtimes/http/package.json), [frontend manifest](../../../application/frontend/package.json) and frozen workspace lockfile.

| Concern              | Backend                                 | Frontend                                |
| -------------------- | --------------------------------------- | --------------------------------------- |
| Language             | TypeScript                              | TypeScript                              |
| Framework            | NestJS with NodeAdapter                 | React                                   |
| Build                | TypeScript                              | Vite                                    |
| Management API       | GraphQL (Apollo, code-first)            | Apollo Client                           |
| Realtime             | Colyseus rooms, schema and StateView    | Colyseus SDK and native React hooks     |
| DI                   | NestJS built-in                         | Inversify                               |
| Persistence          | Drizzle and PostgreSQL                  | -                                       |
| Identity             | Better Auth                             | Native Better Auth client               |
| Durable jobs         | pg-boss                                 | -                                       |
| Client workflows     | -                                       | XState                                  |
| i18n                 | nestjs-i18n                             | react-i18next                           |
| UI                   | -                                       | Mantine behind presentation ports       |
| Forms                | -                                       | TanStack Form behind presentation ports |
| Routing              | -                                       | React Router behind presentation ports  |
| Observability        | OpenTelemetry with optional OTLP export | -                                       |
| CAPTCHA coordination | Optional Valkey                         | Optional Cap widget                     |
| Tests                | Vitest                                  | Vitest and Testing Library              |
| Lint                 | Biome and dependency-cruiser            | Biome and dependency-cruiser            |

### Data model

The [Drizzle schema](../../../application/backend/src/platform/database/src/schema.ts)
is the persistence source of truth. Native authentication tables belong to
Better Auth; durable job tables belong to pg-boss.

```text
User -> OrganizationMember -> Organization -> Project -> Game
User -> hosted Party                                    |-> Quiz -> Question -> Answer
                                                        |-> Prediction -> Prompt -> Option
                                                        |-> Party
                                                            |-> immutable played content
                                                            |-> PartyParticipant -> optional User
                                                            |-> RoundExecution -> Score
                                                            |-> PartyCommandReceipt
                                                            |-> PartyOwnership
```

A guest is a native anonymous identity. `PartyParticipant` remains stable after
that identity is retired or linked to an account, preserving scores and played
history. Database constraints and explicit transactions protect these relations;
soft deletion applies only where the corresponding business model defines it.
