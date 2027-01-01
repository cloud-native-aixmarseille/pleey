# Development Reference

## Prerequisites and setup

Install Docker Compose and the tools pinned in [`mise.toml`](../../../mise.toml).
The workspace uses one pnpm lockfile. Builders need a free Docker account and
`docker login dhi.io`; people installing published Pleey images do not.

```sh
pnpm install --frozen-lockfile
make setup
```

Open `http://pleey.localhost:8080`. Development fixtures create
`admin@pleey.com` / `admin123` and `player@pleey.com` / `player123`.
Never seed a production installation. See the [deployment guide](../deployment/index.md).

## Available commands

Run `make help` for the maintained entrypoints. `make dev` uses Compose watch.
`pnpm build`, `pnpm lint:ci`, `pnpm test:ci` and `pnpm docs:check` are the root
contracts. They preserve per-package scripts and use native pnpm filtering.
`make test-e2e` creates an isolated production installation and removes its data
on completion; it does not reset a developer database.

Use `make dependencies-update` to review upgrades and `make dependencies-audit`
to inspect advisories. Review manifest and lockfile changes and run affected checks.
Do not add another package manager, per-package lockfile or task orchestrator.

The [compiler split](../architecture/adr/0047-separate-typescript-compilation-and-analysis.md)
keeps the JavaScript compiler API in the workspace root. Import `typescript`
directly in repository scripts. Run a package's build or typecheck with
`pnpm --filter <package>` to use its own compiler.

## Business rule ownership

Follow [ADR 0045](../architecture/adr/0045-enforce-business-rule-ownership.md).
Before changing a branch, classify the decision it makes:

- Domain policies own permissions, eligibility, state transitions, scoring,
  retention, content acceptance and other product rules.
- Application use cases own workflows and the ordering of effects through ports.
- Infrastructure owns database/SDK calls, native representation mapping,
  technical validation and failure translation, locking and resource lifecycle.

Infrastructure must not invent or duplicate a business decision, including
inside SQL, native callbacks, queue consumers or private helpers. Pass plain
facts to the existing policy and apply its returned decision. If no owner
exists, introduce a focused domain policy or application operation with a
concrete caller. A helper that only renames an inline condition is not a fix.
Policy classes belong in `domain/` (frontend `domains/`); use cases belong
in `application/`. Shared business contracts follow the section below.

Preserve atomicity: persistence adapters read fresh facts under their existing
locks, invoke the core policy and commit its effects in the same transaction.
Keep ORM types and SQL out of policy contracts. Do not move authorization
before the lock or turn a batched operation into per-item database round trips.
SQL prefilters and aggregates may implement a documented domain-owned rule;
they must not be its only definition or bypass its mutation-time enforcement.
Missing-row/conflict mapping and SDK error translation are adapter behavior,
not permission to implement product rejection there.

Before declaring a change complete, review affected infrastructure decisions,
identify their core owner and run architecture lint plus the relevant behavior
tests. Test policy decisions directly with plain fixtures; retain integration
coverage for transactions, concurrency and native adapters. Passing import
checks does not prove that responsibility is correct. Do not suppress a
boundary check, rename a misplaced policy or cast SDK types to hide a violation.

## Business module ownership

Follow [ADR 0046](../architecture/adr/0046-enforce-business-module-ownership.md).
Identify both the layer and the business owner before adding a rule. A domain
folder in the wrong module is still a boundary violation. Questions belong to
games, theme asset permissions to themes, participation to parties, accounts to
identity and project membership to workspaces.

Reusable media code receives owner-selected requirements and opaque references.
It must not switch on a question/theme/party discriminator, import their policies,
or query their tables. Each owner supplies its publication and reference adapters.
Apply the same rule to browser media handling. Moving foreign rules into shared
contracts, composition callbacks or renamed helpers does not fix ownership.

A module never writes another module's tables. Use an owner-implemented operation,
with a narrow public persistence contract when the existing atomic transaction must
span owners. Only infrastructure/composition may pass a native transaction through
that contract. Keep authorization, receipts and effects under the original locks.
Read models may join peer facts; they must not invent peer lifecycle rules.

Authentication/retirement/transfer tables and game-authoring child tables are
private to their business owners. Request session access and authored-stage counts
through their public operations. A session snapshot must be checked at the final
database time after blocking reads, without adding one query per player. Keep
shared party-setting normalization in the party policy, not the database platform.
Realtime adapters map owner-produced score projections; they do not calculate
points, scoring exclusions or previous totals. Do not copy these rules into
callbacks, SQL filters or aliases to evade the guards.

`pnpm lint:architecture` checks declared schema ownership, foreign mutations and
media consumer dependencies, alongside the existing layer/package checks. Keep
schema ownership current when adding a table. Review the semantics of conditions
and SQL as well: static checks cannot prove arbitrary business responsibility.
Test a rule with its owner; test atomic cross-owner publication and recovery at
an integration boundary using the real owner adapters.

## Shared domain package

[`application/domain/`](../../../application/domain) is the private repository
package `@pleey/domain` for contracts and deterministic policies
consumed by backend and frontend. [ADR 0022](../architecture/adr/0022-evaluate-a-shared-frontend-backend-library.md)
owns the decision and eligibility scope.

Extract a declaration only when it has an identified cross-application consumer
and remains framework-neutral. Keep the following in the application that owns
them:

- NestJS, React, Drizzle, Apollo, Better Auth, Colyseus, browser and Node runtime capabilities;
- authorization enforcement, persistence and side effects;
- signing, hashing, media bytes and storage access;
- private or audience-incomplete runtime state;
- translation copy and transport-specific client diagnostics.

Use one explicit feature entry point such as `@pleey/domain/game`,
`@pleey/domain/identifier` or `@pleey/domain/identity`. Do not add a catch-all package barrel or application
reexport wrapper for a shared declaration. Preserve an application adapter only
when its runtime representation or enum vocabulary intentionally differs from
the shared public contract.

Shared source lives under `application/domain/src/` and remains framework-free TypeScript.
Use `@pleey/domain/pagination` for pagination contracts and limits, and
`@pleey/domain/permissions` for permission results and their deterministic decoder. Its native TypeScript build emits
JavaScript and declarations before dependent packages build; production exports
resolve those compiled files. The explicit `pleey-source` condition is for tooling and tests. Update both applications to
consume a moved contract before deleting the superseded local file. A runtime
projection must be mapped at its infrastructure or presentation boundary;
importing a shared type does not grant the frontend access and does not
authorize the backend to expose a private field.

Identifier parsing is shared through `@pleey/domain/identifier`. Application
adapters provide the local `DomainError` strategy so runtime-specific error
construction and `instanceof` behavior remain owned by each application.

[`@pleey/domain/i18n`](../../../application/domain/src/i18n) owns localized
meaning only for exported public business error codes. Screen labels,
accessibility copy, email content and application-local errors remain in their
application catalogs. Add a shared message only when the same error code is
public in both runtimes and follows [ADR 0025](../architecture/adr/0025-share-business-error-translations.md).

Party lifecycle vocabulary, settings, pagination bounds and curated theme data
are shared only at their deterministic contract level. Runtime party
projections, transport envelopes and app-local error adaptation remain owned by
their application.

For package, lockfile, policy or API-surface changes, run:

```bash
node scripts/check-shared-domain-package.mjs
node scripts/check-shared-translations.mjs
pnpm --filter '@pleey/backend-*' lint:ci
pnpm --filter @pleey/frontend-web lint:ci
pnpm --filter '@pleey/backend-*' --if-present test
pnpm --filter @pleey/frontend-web test
```

After changing `application/domain/src/i18n/index.ts`, regenerate generated
backend namespaces with:

```bash
node scripts/check-shared-translations.mjs --write
```

Changes to package boundaries require the actual dependency-cruiser checks and
fixtures under `scripts/architecture.spec.ts`. Biome and distinct resolver,
naming, module-export, pagination and DI guards remain blocking checks.

## Application images and CI

[`docker/images/Dockerfile`](../../../docker/images/Dockerfile) owns the build, development,
test and production stages. DHI Node, Docker CLI and Nginx references are pinned by version and
multi-platform digest. Maintainer CI uses `vars.DHI_USERNAME` and
`secrets.DHI_TOKEN`; tokens never enter build arguments or image layers.
Serving roles, the upgrade command and frontend have separate published images.

The [shared workflow](../../../.github/workflows/__shared-ci.yml) runs the shared
repository linter, workspace checks, CodeQL, dependency review, native AMD64 and
ARM64 image tests, isolated production browser journeys and Helm qualification.
The [routing action](../../../.github/actions/determine-pr-checks/action.yml)
selects documentation-only checks only when every changed path qualifies.
Its fail-closed final gate verifies actual job results for the selected route.

Image candidates are tested by digest. Promotion requires all mandatory checks.
The [Helm workflow](../../../.github/workflows/__helm-ci.yml) generates coordinated
image settings, prepares one archive, runs chart-testing lint and native
Helm/Kind lifecycle checks on that archive, then uploads its unchanged bytes.
Do not edit or rebuild it in a publication job. A failed validation requires a
new successful qualification before publication.

Run `make lint` for application checks and the shared repository linter. Rendered
Kubernetes manifests are also checked with strict kubeconform schemas and server
validation on the supported cluster. The application chart never installs shared
controllers or CRDs. See [chart qualification](../deployment/qualification.md).

## Release notes and artifacts

The [release workflow](../../../.github/workflows/release.yml) targets the same
source revision that built the candidates. Before dispatching it, complete the
[workstation capacity gate](../deployment/qualification.md) for that revision.
It creates a draft, publishes the
qualified archive and attaches `release-manifest.json`, `compose.images.env`,
`helm-images.json` and the deployment bundle before publishing the release.
The manifest identifies image digests, architectures, schema bounds and introduced
contract versions. All role images use one Pleey release version.

The release summary uses the existing `CHANGELOG_SUMMARY` provider configuration.
Release runs are serialized. Retry publication with its retained qualified
artifact; after artifact expiry, rerun qualification. Database rollback is a
separate operation from restoring application image tags.

## Documentation Maintenance

The [main workflow](../../../.github/workflows/main-ci.yml) generates Helm docs
after successful CI when chart or generator inputs may have changed. The
`helm/generate-docs` action compares the triggering checkout with the latest
successful main push run, including
changes left pending by failed or cancelled runs. Only changes confined to
`application/`, `docs/`, `e2e/` and the root `README.md` can skip generation.
Charts, generated chart docs, shared scripts, workflow/action pins, root
configuration and unknown paths require generation.

Missing history, API/Git failures, incomplete comparisons, local changes, checkout
mismatches and uncertain ancestry keep generation enabled. Rerun main CI to force
regeneration. If chart-doc
templates or configuration begin consuming an excluded tree, update the
`skip-if-only-changed` input in the main workflow. Keep the action after required
checks on every default-branch push; independent filters would make its successful
workflow baseline unreliable.
Release documentation generation remains unconditional after release metadata
changes. Bot writes still wait for successful CI.

Development docs under `docs/technical/development/**` describe the current approved repository state only.

- Update the relevant development docs in the same change as any tooling, behavior, contract, workflow, or deployment change.
- Do not keep superseded, transitional, compatibility, rollout, or upgrade-only guidance in these reference pages.
- Put decision history in ADRs and put time-bounded operational procedures in dedicated runbooks instead of preserving them in long-lived reference docs.

## Release upgrade code

Follow [ADR 0044](../architecture/adr/0044-isolate-release-migrations-from-serving-code.md)
for release migration ownership. `@pleey/upgrade` lives at
`application/upgrade/` and ships as the release's `upgrade` image.

Put release-specific historical schema/data/file/configuration conversion and
its fixtures in that package. Keep current schema types, clients, business
rules, ordinary jobs and restore primitives with their current owners. Do not
add old-format branches to current readers or run upgrade consumers in normal
workers. Supported previous data belongs in upgrade tests; current behavior
tests use the current representation.

Enforce one-way production dependencies through architecture lint and image
qualification: backend, frontend and shared domain cannot depend on the upgrade
package. The upgrade package consumes explicit reusable contracts/adapters
without importing serving startup. Keep orchestration and ports separate from
database/storage adapters and CLI presentation.

For each persistent-state change, identify the supported source state and add
the required upgrade step and verification in the same PR. Preserve published
SQL checksums, restartability and the activation gate from ADR 0044. Keep
release-specific procedures in the release runbook; a breaking release never
implies permission to discard existing data. Verify the dependency graph and packaged image contents with each release.

## Application Guides

- [Backend development](./backend/index.md)
- [Frontend development](./frontend/index.md)

## Frontend Implementation Specs

Test frameworks: **Vitest** (backend + frontend), **Playwright** (end-to-end).

Keep the Playwright image in [`docker/images/Dockerfile`](../../../docker/images/Dockerfile)
aligned with the exact browser package resolved in [`pnpm-lock.yaml`](../../../pnpm-lock.yaml).
The image supplies the browser binaries; test reports use the invoking UID/GID.
`make test-e2e` runs against an isolated production Compose stack. Guide capture
uses `scripts/run-usage-docs.sh capture`; `check` validates existing screenshots.

## Test Writing Rules

- Follow Arrange-Act-Assert explicitly: keep setup, execution, and verification distinct, and do not resume acting after the assertion phase starts.
- Avoid testing the same behavior multiple times in one test. For async failures, prefer one assertion chain per execution instead of reusing the same promise for class and payload checks.
- Prefer shared fixtures and test doubles from `src/test-utils/` over inline helpers inside spec files.
- Keep fixture defaults broad and override only the fields that matter for the scenario.
- Use mocks, stubs, and spies only for collaborators or boundaries that need isolation; do not replace simple value objects or deterministic domain state with doubles.
- Keep unit specs colocated with the module they validate and name them after that module with a `.spec.ts` or `.spec.tsx` suffix. Keep the existing dedicated integration locations for `test/` and `*.int.spec.ts`.

Repository enforcement:

- Lint rejects `beforeEach` and `afterEach` inside spec files so Arrange stays local to each test.
- Lint rejects inline `create*Fixture` and `create*Mock` helper declarations inside spec files so reusable setup stays in shared test utilities.
- Lint rejects repeated async `expect(...).rejects` or `expect(...).resolves` chains on the same subject inside a single test.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/) required:

```text
<type>[scope]: <description>
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `perf`, `ci`, `build`

The root [commitlint configuration](../../../.commitlintrc.json) extends
`@commitlint/config-conventional` and is shared by commit-message and PR-title
validation. Header, body and footer length limits are disabled to accommodate
Dependabot's generated titles, dependency tables and metadata. The remaining
Conventional Commits rules still apply to both contributors and bots. Keep
handwritten subjects concise and specific.

```text
feat(quiz): add timer pause functionality
fix(auth): resolve JWT token expiration issue
refactor(game): simplify score calculation logic
```

## Coding Standards

- SOLID, ACID, DRY, KISS
- Prefer factorization when the same structure or decision repeats; remove redundant abstractions, branches, wrappers, and parameters instead of keeping parallel code paths
- Do not introduce deprecated APIs, config keys, or helper methods into new code; when typings, editor diagnostics, or official docs mark an API as deprecated, switch to the current supported replacement.
- Prefer the current documented API shape over compatibility aliases or chained helpers, even when older syntax still works.
- Descriptive names, no magic numbers, early returns
- Use the owning contract's enum for finite business values, including capabilities, lifecycle states and commands. Reuse an existing enum before defining one; share vocabulary across application boundaries through `@pleey/domain`. Derive validation from the enum, keep persistence representations in infrastructure, and preserve serialized values. Framework-owned literals, field names and ordinary text do not need duplicate enums.
- All user-facing text via i18n translation keys (both `en` and `fr`)
- Error messages from domain error code enums, translated at transport layer
- No hardcoded strings in UI
- WCAG 2.1 AA compliance mandatory for UI changes

### Dead Code & Translations

- No dead code: every exported function, class, component, and public method must have consumers
- No orphan translations: every key must be used, every user-facing string must have a key
- Applies to both backend and frontend - enforce on every PR

### Naming

```typescript
const userName = "John"; // variables, functions: camelCase
class UserService {} // classes, components: PascalCase
const API_URL = "http://localhost"; // constants: UPPER_SNAKE_CASE
```

### Error Handling

Runtime application code must throw domain errors, not bare `Error`.

- Prefer a domain-specific error class such as `new GameNotFoundError({ gameId })`.
- When a dedicated class does not exist, use `createDomainError(definition, context)`.
- Always pass a non-empty, relevant `context` object with the best local identifiers or failure facts available, such as `projectId`, `userId`, `fileName`, or a short `reason`.
- Framework exceptions (`HttpException`, etc.) stay in presentation or framework-boundary code only.

Process-startup, config, and tooling code outside the runtime application layers may still use plain `Error` when no domain boundary exists.

### i18n

- Backend: `application/backend/src/modules/<module>/src/i18n/`
- Frontend: `application/frontend/src/presentation/**/i18n/`, assembled by `application/frontend/src/i18n/translation-resource-composer.ts`
- Feature-specific keys stay in feature scope - no cross-feature key reads
- Use the straight ASCII apostrophe (`'`, U+0027) in translation values for every locale. Curly apostrophes (U+2018 and U+2019) are forbidden. Use suitable string delimiters or escaping to preserve the straight apostrophe; keep language accents intact.

### HTTP Requests

- No duplicate requests for the same data - colocate queries, use caching, deduplicate at the gateway/facade level

### Module exports and runtime services

- Import contracts from the module that defines them. Port modules define their own contracts and must not forward exports, including imported aliases or type-only exports.
- Backend domain and application service modules expose classes with instance methods. Inject those classes into runtime consumers and register them in the owning app module; do not export standalone service functions. Domain policy classes stay framework-independent.
- `check-module-exports.mjs` enforces these rules in both application lint pipelines; the existing DI guard enforces container-based consumption.

### Dependency Boundaries

Enforced by Biome `noRestrictedImports` in each app's `biome.json`. Violations fail CI. See [architecture](../architecture/) for the conceptual rules.

## Architecture Decision Records

Every architecture, technology, or design choice must start with an ADR before implementation starts.

- Create the ADR first under [docs/technical/architecture/adr/](../architecture/adr/index.md).
- Use the repository template at [docs/technical/architecture/adr/template.md](../architecture/adr/template.md).
- Name ADR files with a zero-padded sequence and kebab-case title, for example `0001-example-decision.md`.
- Start with `Status: Proposed`, then update the ADR as the decision is accepted, rejected, or superseded.
- Do not use free-form proposal docs for these decisions when an ADR is required.

## PR Process

1. Branch from `main`: `git checkout -b feat/my-feature`
2. For architecture, technology, or design changes, add or update the ADR first
3. Make changes, add tests, update translations
4. `make ci` (lint + test)
5. Commit with conventional commit message
6. Push and open PR
7. PRs blocked if translations or error enum mappings are missing
