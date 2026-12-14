# Frontend Reference

`application/frontend/` contains the browser application. Its supported library
versions live in [the package manifest](../../../application/frontend/package.json).
Browser-safe shared contracts come from `@pleey/domain`.

## Directory Structure

```text
src/
  domains/          # Entities, business rules, errors and value objects
  application/      # Use cases, facades and consumer-owned ports
  infrastructure/   # Native auth, Colyseus, GraphQL, routing and UI adapters
  presentation/     # Screens, hooks, routes, translations and shared UI
  app/              # Bootstrap, dependency injection, providers and routing
  test-utils/       # Scoped fixtures, adapter doubles and render helpers
```

## DI System (Inversify)

### Service Identifiers

An application port owns its injection token. Business code imports that port,
not its concrete SDK adapter or the container. Feature bootstrap modules under
`app/bootstrap/modules/` bind providers and assemble feature dependencies.

### Container Modules

`createAppContainer` builds the installation's container after loading and
validating `/api/runtime-config`. The backend owns capability booleans. The
frontend uses them to hide unavailable entrypoints and avoid loading optional
clients; it never grants permissions or enables a backend capability itself.

### React Bridge

App provider factories supply typed feature contexts above route content.
Presentation reads those contexts and application-facing hooks. It never obtains
the container or constructs a second authentication or realtime SDK client.
Provider ordering is declared by the bootstrap factories.

## Use-Case Pattern

Keep business operations in small classes with one `execute()` entrypoint and
constructor-injected ports. Adapters map SDK values to application inputs/results.
Inversify metadata is allowed; native networking, browser storage and SDK control
remain in infrastructure or composition.

## Facade Pattern

Feature facades combine related use cases for screens, for example workspace
selection and authorized content lists. They do not duplicate native session,
reconnection, retry or room-state ownership.

## Framework Abstractions

Shared ports isolate third-party UI, forms, routing and translation frameworks.
Reuse the native adapter implementations and the design system.

| Port              | Adapter                          | Library       |
| ----------------- | -------------------------------- | ------------- |
| `RoutingPort`     | `ReactRouterRoutingAdapter`      | React Router  |
| `UiPort`          | `MantineUiAdapter`               | Mantine       |
| `FormPort`        | `TanstackFormAdapter`            | TanStack Form |
| `TranslationPort` | `ReactI18nextTranslationAdapter` | react-i18next |

## Presentation Layer

### Screens

Use presentation hooks such as `useAuth`, `useParty`, `usePresentationTranslation`
and `usePresentationNavigate`. User-facing text uses feature translations; shared
application recovery copy belongs in the shared namespace. Domain error codes map
to messages at the boundary. Never show raw SDK errors, SQL or credentials.

### UI Component Library

Compose controls from `presentation/shared/ui/`. Its action, form, feedback,
layout, navigation and overlay components own the library-specific rendering.
Player screens preserve mobile density, keyboard access and explicit feedback
for pending or uncertain commands.

### Routing

Each feature supplies a `RouteFactory`. `RouteRegistry` collects routes beneath
the persistent providers. Player routes load eagerly; management, identity and
editor screens use lazy boundaries. A route failure renders the shared recovery
screen without unmounting the native session and room owners.

### i18n

Each feature owns its translations under `presentation/<feature>/i18n/`. Update
English, French and affected usage guides together. See [guide authoring](../development/frontend/user-guides.md).

## Bootstrap

The bootstrap owns one `BrowserInstallationAdapter` per document. It listens
before runtime configuration loads. The lazy `/install` route receives the
application `InstallationPort` through its route factory. Keep native events
in the adapter and call the one-shot prompt directly from a user gesture.
The [installation and update contract](./adr/0036-add-an-installable-pwa-with-conservative-updates.md)
reuses the normal browser identity, recovery and release checks.

The immutable frontend image first loads the public backend configuration with
`no-store`. Invalid or unavailable configuration displays explicit retry guidance.
A confirmed unsupported configuration contract displays update guidance. The
configuration contains no secrets; the same image serves every installation.

Better Auth owns cookie sessions. Guest creation happens only on explicit play,
after confirmed session absence, under native Web Locks. Unavailable checks keep
the existing identity. Unsupported secure-context/lock conditions display guidance.
The browser does not persist authentication tokens or guest credentials.

XState coordinates product-level identity linking, party attachment and uncertain
command status. `@colyseus/react` owns one native room connection above party routes,
and the SDK owns reconnect attempts. Native read-only snapshots remain the game
state source. A transport drop, route change or component cleanup never executes
business Leave. Leave and controller takeover are explicit authorized commands.

A confirmed party protocol mismatch is distinct from a network or asset failure.
Reload is always user-triggered and blocked during timed play or an unresolved
command. The last known timed-play constraint survives connection loss. There is
no version polling or automatic page reload during play. Incompatible deployments
require declared maintenance; compatible clients keep playing.

## GraphQL

### Codegen

The schema is generated by `@pleey/backend-http` into
`application/backend/src/runtimes/http/src/schema.gql`. Operations and generated
typed documents live in frontend infrastructure. Regenerate schema and client
contracts together after an API change.

### Client

`GraphqlClient` wraps Apollo for management reads and mutations. Native cookies
authenticate requests; no bearer-token or refresh-token middleware remains.
No-cache and explicit-refresh policies preserve current authorization. Identity
changes invalidate private pending responses. Mutation retries must not invent
new acceptance after an uncertain outcome.

## Key Biome Boundaries

Biome and architecture guards prevent inward layers from importing infrastructure
or presentation. Screens cannot import SDKs or their adapters directly. Feature
composition stays under `app/`; browser-shared contracts stay independent of
frontend frameworks. Run the package lint and workspace architecture checks before
merging, and use existing behavior tests for the changed boundary.
