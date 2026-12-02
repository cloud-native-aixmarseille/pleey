# Architecture Reference

## Overview

Pleey is a real-time interactive game platform (quiz, prediction) with a host/player model. Its pnpm workspace contains sibling backend packages under `application/backend/src/`, the web frontend at `application/frontend/`, the shared domain library at `application/domain/`, end-to-end tests at `e2e/`, and CI tooling. The backend grouping directory is not a package. See the [backend package map](./backend.md) for source and runtime ownership.

All architecture, technology, and design choices must start with an ADR. See [ADR Index](./adr/index.md) before proposing or implementing any structural change.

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

Domain/application layers throw plain `Error(errorCode)` using enum error codes. Transport-level filters/mappers translate these to HTTP status codes and localized messages. No framework exceptions leak into domain or application.

### Boundary Enforcement

Biome `noRestrictedImports` overrides, app-local GritQL plugins under `application/backend/biome/plugins/` and `application/frontend/biome/plugins/`, plus targeted custom scripts:

- `scripts/check-naming.mjs` — enforces naming conventions for exports

## Architecture Decision Records

Architecture Decision Records are mandatory for architecture, technology, and design choices.

- ADR workflow and registry: [ADR Index](./adr/index.md)
- ADR authoring template: [ADR Template](./adr/template.md)
- Owner-validated modernization (ADRs 0028-0039): [Decisions and implementation phases](../plans/0027-0036-architecture-modernization/index.md)

### Tech Stack Summary

Exact supported versions belong to the [database manifest](../../../application/backend/src/platform/database/package.json), [HTTP manifest](../../../application/backend/src/runtimes/http/package.json), [frontend manifest](../../../application/frontend/package.json) and frozen workspace lockfile.

| Concern       | Backend                                      | Frontend                                   |
| ------------- | -------------------------------------------- | ------------------------------------------ |
| Language      | TypeScript                                   | TypeScript                                 |
| Framework     | NestJS                                       | React                                      |
| Build         | TypeScript and Nest CLI                      | Vite                                       |
| API           | GraphQL (Apollo, code-first)                 | Apollo Client                              |
| Realtime      | Socket.IO (via `@nestjs/platform-socket.io`) | socket.io-client                           |
| DI            | NestJS built-in                              | Inversify                                  |
| ORM / DB      | Prisma + PostgreSQL                          | —                                          |
| Auth          | Passport JWT                                 | Context-based session                      |
| i18n          | nestjs-i18n                                  | react-i18next                              |
| UI            | —                                            | Mantine (behind port abstraction)          |
| Forms         | —                                            | TanStack Form (behind port abstraction)    |
| Routing       | —                                            | react-router-dom (behind port abstraction) |
| Observability | OpenTelemetry with optional OTLP export      | —                                          |
| Cache         | Valkey                                       | —                                          |
| Tests         | Vitest                                       | Vitest + Testing Library                   |
| Lint          | Biome and dependency-cruiser                 | Biome and dependency-cruiser               |

### Data Model (Prisma)

Core entities:

```text
User ─┬─ avatar → Media
      ├─ OrganizationMember → Organization
      └─ hosts → Party

Organization → Project → Game ─┬─ Quiz → Question → QuestionAnswer
                                ├─ Prediction → PredictionPrompt → PredictionOption
                                └─ Party ─┬─ Guest
                                          └─ Score (User or Guest)
```

All tables: `snake_case` mapping, soft-delete via `deletedAt`, `createdAt`/`updatedAt` timestamps.
