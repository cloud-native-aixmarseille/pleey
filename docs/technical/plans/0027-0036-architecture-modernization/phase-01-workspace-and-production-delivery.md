# Phase 01: Workspace and production delivery

- Plan status: Design review complete. P01-A/N/B/G/I/R validated on 2026-11-30; P01-H/V/C/S/L/Q chart rebuild choices validated on 2026-12-01; implementation not started.
- Approved scope: [ADR 0040](../../architecture/adr/0040-sequence-complete-modernization-cutovers.md).
- Prerequisite: Architecture documentation adopted on the implementation base.
- Proposed PR: `build(workspace): deliver reproducible production artifacts`.
- Next release: [Phase 02](phase-02-core-runtime-cutover.md).

Read the [shared execution contract](index.md#implementation-review-and-execution). This PR must install, upgrade and run the complete current product. It establishes lasting delivery infrastructure without porting Prisma, authentication or Socket.IO to temporary replacements.

## Owner validation

Inherited choices: pnpm, preserved application roots, separate role images, DHI Community Debian Node images, latest stable Node including Current, AMD64/ARM64, Compose/Helm, Gateway API/Traefik and dedicated migration tasks under [ADRs 0034](../../architecture/adr/0034-release-complete-self-hosted-production-versions.md) and [0039](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md).

| ID    | Selection to validate         | Recommendation and consequence                                                                                                                                                                                  | Status               |
| ----- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| P01-A | Workspace execution           | Native pnpm workspaces/filtering and existing Make/CI entrypoints; no new monorepo task engine                                                                                                                  | Validated 2026-11-30 |
| P01-N | Package strategy and names    | One `@pleey/backend-<role>` package per runtime; `@pleey/frontend-web`, `@pleey/e2e`, retained `@pleey/domain`; CI package renamed to `@pleey/ci-determine-pr-checks`                                           | Validated 2026-11-30 |
| P01-B | Reusable backend layout       | Sibling `shared`, `http`, `migrate` and later runtime packages under `application/backend/`; the grouping directory is not an application package; each child owns source/tests/build/output and public exports | Validated 2026-11-30 |
| P01-G | Architecture lint integration | Biome plus dependency-cruiser for the resolved package/layer graph; retain useful distinct guards; adds a development dependency and scan, without a custom resolver                                            | Validated 2026-11-30 |
| P01-I | Artifact names                | Match executable packages: `backend-http`, `frontend-web`, `backend-migrate`, then other `backend-<role>` images only in their introducing phases                                                               | Validated 2026-11-30 |
| P01-R | Release contract              | One Pleey version across role images and `release-manifest.json` with source identity, image digests, schema bounds and introduced contract versions; one migration task before compatible activation           | Validated 2026-11-30 |

The original selections above remain validated. On 2026-12-01, the owner requested rebuilding the Helm chart from scratch. [ADR 0041](../../architecture/adr/0041-rebuild-helm-delivery-with-explicit-ownership.md) records the source/render audit, alternatives and these additional individually validated choices:

| ID    | Selection to validate          | Recommendation and consequence                                                                                                                                           | Status               |
| ----- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| P01-H | Chart structure and ownership  | Native `pleey` umbrella at `charts/application`, scoped child charts and root-level upstream services; shared controllers/CRDs managed separately                        | Validated 2026-12-01 |
| P01-V | Child scopes and values        | `backend.config` owns shared runtime settings, `backend.roles` owns independent role workloads, `frontend-web` owns browser delivery, and upstream services are siblings | Validated 2026-12-01 |
| P01-C | Frontend runtime configuration | Public backend configuration endpoint through a fixed same-origin route; native Nest response handling and a typed frontend adapter, extended by later capabilities      | Validated 2026-12-01 |
| P01-S | Secrets and rendering          | Existing Secret references, explicit provisioning/rotation and deterministic rendering; no generated secrets/certificates or live-state-dependent defaults in templates  | Validated 2026-12-01 |
| P01-L | Release and data lifecycle     | Ordinary migration Job with schema-gated application startup, deterministic identity and explicit maintenance/recovery; qualify fresh installs and upgrades              | Validated 2026-12-01 |
| P01-Q | Chart qualification            | Match shared linter policies, then native Helm and chart-testing/Kind; helm-docs generation and focused native lifecycle/security scenarios                              | Validated 2026-12-01 |

Names describe the implementation target, not packages already present. All Phase 01 selections are owner validated. Approval does not certify packaging or production qualification as complete.

## Starting points

The [official Nest module audit](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#official-nest-module-audit) confirms native module/lifecycle composition and existing Terminus health checks for this phase. Keep the current product operational during package moves. Database, mail and HTTP-protection proposals belong to the coordinated Phase 02 cutover, so Phase 01 must not create temporary wrappers or introduce replacement engines early.

| Current surface                                                                                                                                                                                                                                                                                                                                  | Required treatment                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| [Backend manifest](../../../../application/backend/package.json), [frontend manifest](../../../../application/frontend/package.json), [shared manifest](../../../../application/shared/package.json), [Browser test manifest](../../../../e2e/package.json), [CI routing manifest](../../../../.github/actions/determine-pr-checks/package.json) | Include the existing projects and introduced backend role packages; preserve distinct checks and exports     |
| [Backend Dockerfile](../../../../application/backend/Dockerfile), [frontend Dockerfile](../../../../application/frontend/Dockerfile), [root Dockerfile](../../../../Dockerfile)                                                                                                                                                                  | Replace active npm installation/build paths; preserve development, CI and production consumers               |
| [Compose](../../../../compose.yaml), [Makefile](../../../../Makefile), [test runner](../../../../scripts/test-runner.sh)                                                                                                                                                                                                                         | One package-manager path; separate development from production without losing existing commands              |
| [Shared CI](../../../../.github/workflows/__shared-ci.yml), [main CI](../../../../.github/workflows/main-ci.yml), [release](../../../../.github/workflows/release.yml), [routing action](../../../../.github/actions/determine-pr-checks/action.yml)                                                                                             | Update cache inputs, artifact identities, dependency installation and routing tests together                 |
| [Helm chart](../../../../charts/application/Chart.yaml), [migration Job](../../../../charts/application/charts/backend/templates/migration-job.yaml), [temporary chart packager](../../../../scripts/package-temp-chart.sh)                                                                                                                      | Rebuild chart delivery, preserving installation data/ownership and replacing obsolete packaging consumers    |
| [Bootstrap](../../../../application/backend/src/app/main.ts), [configuration](../../../../application/backend/src/app/config/app-configuration.ts), [telemetry](../../../../application/backend/src/infrastructure/telemetry/otel.config.ts)                                                                                                     | Keep the current application working; separate startup concerns and make external diagnostic export optional |

## Ordered implementation

### 1. Freeze the delivery baseline

Record the actual source revision, effective Node/package versions, image/Helm identities and existing installation inputs. Run the existing smoke journeys before changing delivery: account login, content creation, guest/private party join, one scored question, authorized media and results. Use synthetic data and an isolated installation, preserving the user's workspace and running services.

Inventory all npm invocations and lockfile consumers, including Docker COPY instructions, usage-document validation, Dependabot, CI routing and `.github/actions/determine-pr-checks`. Preserve a check's behavioral intent when replacing its package-manager invocation. Do not copy stale architectural version tables into runtime pins.

### 2. Establish the workspace

Create root `package.json`, `pnpm-workspace.yaml` and one `pnpm-lock.yaml`. Include reusable backend code, the HTTP/migration role packages and the existing frontend/shared/test/CI projects. Use `application/backend/*` for introduced sibling packages, plus the existing frontend/shared/test/CI roots. Do not include `application/backend/` itself as a package. Workspace globs and build scopes must not overlap source/output ownership. Pin pnpm through `packageManager` and align the selected Node version in `mise.toml`, CI and Node images. Use `workspace:*` for internal dependency resolution.

Follow [ADR 0039's package map](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#workspace-packages-and-entrypoints) validated in P01-B. Give each introduced role a real manifest, production dependency declarations, build/start target and narrow exports. Reusable backend code retains the selected layer boundaries and has no executable startup side effects. Keep one copy of each rule/adapter, without moving domain/application into separate packages.

Move reusable backend source and retained Prisma schema/migration assets into `application/backend/shared/`; move the HTTP bootstrap and HTTP-owned adapters into `application/backend/http/`. The migration package at `application/backend/migrate/` runs the existing native engine against explicitly packaged assets from the shared package. Keep migration provenance and behavior intact; introduce no temporary database/identity/game implementation.

Each package has its own manifest, source/test roots, TypeScript/build targets and output. Remove the enclosing backend application manifest/build target after its consumers switch. Update all affected source paths, aliases, Nest assets, Prisma generation, GraphQL schema/code generation, Vitest fixtures, guards, Docker COPY instructions, Make/CI working directories, configuration readers and scoped instructions in the same PR. Public package dependencies replace cross-package private-source aliases; test helpers do not leak into production exports. Keep the shared library free of executable startup side effects. Expose the HTTP composition as `HttpRuntimeModule.register(...)` through `@pleey/backend-http/runtime`, using the native module contract validated in P02-N. This module assembles the current working product; later phases extend its composition without replacing a temporary wrapper or importing its executable bootstrap.

Rename the CI package in its manifest and package-manager references to `@pleey/ci-determine-pr-checks`. Preserve `.github/actions/determine-pr-checks` and its workflow action references; its private test/tooling package is not a production dependency. Update frontend and browser-test package names and every affected filter/script reference together.

Keep `@pleey/domain`'s existing narrow exports and browser/server neutrality. Prove its actual TypeScript/runtime packaging in both built consumers; a successful source import does not prove a production image includes usable workspace dependencies. Do not add a catch-all barrel, framework package or duplicate domain tree.

Map existing project scripts to pnpm without changing their supported test selection. Introduce these root execution contracts using ordinary scripts/filtering:

| Target command                        | Required behavior                                                                               |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`      | Reproduce all workspace dependency resolution without modifying the lockfile                    |
| `pnpm build`                          | Build production applications in their actual dependency order                                  |
| `pnpm lint:ci`                        | Run architecture checks, existing guards, type checks, Biome and workspace linting              |
| `pnpm test:ci`                        | Run existing unit/component/CI-routing suites; isolate required integration services explicitly |
| `pnpm docs:check`                     | Check generated usage references and guide consistency                                          |
| `pnpm --filter @pleey/e2e test:smoke` | Run the preserved smoke selection against an explicitly supplied isolated deployment            |

Implement any missing target in this phase and document it before treating it as available. Preserve focused per-project commands. Do not make a root test command silently reset a developer database.

### 3. Enforce architecture in lint

Implement [ADR 0039's automated contracts](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#automated-architecture-enforcement) with the P01-G-selected integration. Introduce `pnpm lint:architecture` and invoke it from `pnpm lint:ci`. Both local execution and required CI must fail on an invalid edge; do not leave checks informational or dependent on an optional manual job.

Use the validated dependency-cruiser/Biome integration. Select a current supported version compatible with the repository's actual Node/TypeScript toolchain, configure real pnpm exports and aliases, and use `--output-type err-long` for the blocking command. Do not mistake a successful JSON-report command for an architecture pass. The dated isolated probe in ADR 0039 does not replace repository integration checks.

Cover real workspace/package resolution, public exports, alias/relative-path/reexport bypasses, undeclared imports, cycles, frontend-to-backend imports, shared-to-role imports and inappropriate peer-role imports. Keep the P01-B-selected combined-role composition dependencies explicit as that role arrives. Preserve useful existing Biome/Grit and module-export guards, updating scope globs for every new package. Do not replace one regular expression check with another that still misses resolved package relationships.

Use a small fixture set that demonstrates allowed imports pass and forbidden ones fail in the actual checker, rather than tests that only inspect configuration text. Include type-only and literal dynamic imports. Unresolvable project imports fail; computed module loading cannot provide an unchecked boundary escape. Measure the check and avoid repeated full graph scans per package.

Phase 01 enforces the new package topology and current layer contracts. Phase 02 removes retained framework coupling together with the legacy core and enforces the complete framework-free domain/application rule. This does not permit new violations, temporary business-rule copies or blanket lint exemptions. Confirm the current product still runs through the new packages before merging.

### 4. Package deployable artifacts

Reuse multi-stage Docker builds and native pnpm packaging, selecting the actual role package for each artifact. Qualify `pnpm deploy --prod` with the selected pnpm version and actual workspace peer graph; never compensate for missing packages by copying a host `node_modules`. Allow only required dependency build scripts and verify native binaries. Verify role sources are not also packaged inside a reusable dependency, and no role silently relies on another package's undeclared dependencies or private source paths.

Use DHI Community Debian/glibc for Node build/runtime roles. Build stages may contain compilers/package managers; runtime commands must work without a shell or the `curl` executable. Keep the existing web-serving technology unless a separate validated need changes it. Package the current application's required processing binaries where they are actually consumed; move them only when Phase 03 moves that work.

Publish `backend-http`, `frontend-web` and `backend-migrate` now under `ghcr.io/cloud-native-aixmarseille/pleey/`. Replace active old `backend`/`frontend` repository references in publishing, image metadata, Compose, Helm, release assets and guides together. Preserve historical images for recovery; do not keep publishing aliases under the old names. Do not publish empty future-role images. Place the HTTP bootstrap in its real role package at `application/backend/http/src/main.ts`, update Nest/TypeScript build and start configuration, and remove the old executable bootstrap after all consumers switch. The current backend still includes its existing realtime functionality until Phase 02.

Bundle the existing native Prisma migration command and required schema/history assets through the migration role package into its artifact, with secret loading through the established configuration boundary. This is the current supported implementation, not a new migration abstraction. Phase 02 changes its engine while preserving task identity, failure behavior and release ordering.

Build/publish public multi-architecture manifests from immutable candidates, verify upstream/final supply-chain metadata and promote the same digests. Installer pulls must not need DHI credentials. Scope maintainer registry credentials to builds and keep them out of layers/logs.

Implement the validated release asset contract in ADR 0034. Generate `release-manifest.json` from tested artifact metadata, with one Pleey version for all introduced role images. Validate its format, source identity, digest references and supported application-schema bounds before publishing; include contract versions only when their contract is introduced. Compose/Helm release assets must reference the same digests. Keep a single release description, without inventing independent role release trains or a new migration engine.

### 5. Complete Compose delivery and rebuild Helm

Create `compose.production.yaml` using published artifacts, persistent service data, explicit secrets, health checks and one HTTPS origin. Keep development source mounts, mail capture and hot reload in development configuration. Preserve existing effective product dependencies in this phase; no claim that future capability switches already remove them.

Implement the complete chart replacement under the validated choices in [ADR 0041](../../architecture/adr/0041-rebuild-helm-delivery-with-explicit-ownership.md). Inventory the root/local charts, schemas, helpers, vendored CRDs, generated readmes, CI overlays, Make targets, release-value updates and temporary packaging script before replacing them. Migrate every active consumer and remove obsolete templates/locks/helper namespaces/packaging branches in this PR. Preserve existing effective product dependencies until their approved capability cutover.

Create the selected native umbrella/child-chart layout and explicit scoped values/schema contracts. Cover the current HTTP, frontend and migration workloads; future roles appear only with their complete introducing phases. Preserve supported resource identities or supply a tested ownership migration. Verify valid maximum-length release/custom names remain unique, selectors stay stable, service targets match their workloads and HPA values cannot contradict replica ownership. The umbrella/child-chart structure must remain usable by later phases without another rebuild; remove obsolete child implementations and duplicate helper/value ownership together.

Separate shared controller/CRD prerequisites from application resource ownership according to P01-H. Provide pinned upstream setup commands, permissions, readiness checks and reuse instructions. Replace Pleey-owned Ingress routing with Gateway API/Traefik while preserving current HTTP, GraphQL, Socket.IO and authorized media traffic. External database/provider settings and disabled workloads must not install unrelated shared CRDs or services.

Implement P01-V/C/S's complete configuration and Secret contracts. Map the supported values once, reject contradictory/unknown Pleey-owned settings and preserve supported open metadata/provider maps. Deliver the selected public backend endpoint through the same-origin proxy in Compose, Helm and development, using native Nest controller response handling. Map only allowed public settings from typed configuration through a framework-free application projection. Load and validate it in the frontend infrastructure boundary before composition, with bounded failure/retry handling and explicit cache/reload behavior. Verify unauthenticated access, malformed/unavailable responses and configuration changes with the actual built frontend. Remove obsolete deployment-specific `VITE_*` readers/settings together. Keep the same immutable artifacts across installations; Phase 02 extends this endpoint with capabilities. Verify setting changes and documented Secret rotation are consumed, and keep sensitive values out of ConfigMaps, public configuration and test logs.

Implement P01-L's fresh-install and upgrade ordering using the dedicated migration image and actual schema activation checks. Required database resources/credentials must exist before migration; retry reconciles native migration history and concurrent deployment attempts cannot create competing migration owners. Failed migration must not activate incompatible code. Qualify operation identity and retries for each claimed Helm/GitOps execution path, with explicit maintenance for incompatible changes. Preserve database/PVC/Secret ownership and existing data during the old-chart-to-new-chart upgrade; never use uninstall/reinstall with data deletion as its migration strategy.

Deliver role-appropriate security contexts, service accounts/RBAC, health probes, writable mounts, scheduling and bounded shutdown. Implement the documented network traffic policy without unconditional allow-all rules in restrictive paths. Verify permitted and denied connections on an enforcing CNI, including configured external dependencies. Keep application/game lifecycle decisions out of Helm templates and platform scripts.

Integrate P01-Q with the existing shared linter policies and prepared-archive promotion contract, followed by native Helm and chart-testing/Kind. Apply the existing kubeconform policy to rendered manifests with reviewed Kubernetes/custom-resource schemas. Maintain representative values scenarios in `ci/` and native Helm test resources in each owning chart's `templates/tests/`; reuse existing smoke harnesses instead of introducing a Vitest chart suite. Native lint/render/lifecycle scenarios must cover the demonstrated audit failures, including long resource names and deterministic output. Publish intended Helm tests and chart-testing scenarios while excluding disposable helpers/fixtures. Run actual installation, previous-chart upgrade, migration failure/retry, supported recovery and retained-data uninstall/reinstall journeys. Generate docs through helm-docs, build dependencies from reviewed locks and publish the exact qualified archive.

### 6. Finish operations and cleanup

Prove useful logs and health without a collector or reachable OTLP endpoint. Optional collector provisioning uses the approved upstream distribution; export failure remains bounded and nonblocking. Distinguish readiness from process liveness.

Document and rehearse current PostgreSQL backup/restore, matching artifact restoration and explicit maintenance for incompatible upgrades. Preserve migration provenance. Supply installation, upgrade and recovery instructions in `docs/`, keeping root readmes focused on end users.

Remove superseded npm lockfiles from every included workspace project, active npm install/cache paths, obsolete bootstrap references and replaced Pleey routing resources. Preserve historical ADR text and unrelated user resources. Regenerate generated action/workflow/chart documentation through its existing generator.

## Acceptance and failure coverage

Each row is an outcome, not a request for a separate test file. Reuse existing coverage where sufficient.

| ID      | Required proof                                                                                                                                       | Cheapest sufficient layer                       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| P01-T01 | Clean frozen installation, workspace linking, build and generated contracts are reproducible; missing internal package fails explicitly              | Actual workspace/build                          |
| P01-T02 | Existing unit/guard/CI-routing behavior survives command and cache changes                                                                           | Existing Vitest/static checks                   |
| P01-T03 | Production images start on native AMD64 and ARM64, including migration/native dependencies; no required runtime shell                                | Built-image smoke                               |
| P01-T04 | Production Compose fresh install runs the complete current smoke journey without dev services or public seed credentials                             | Isolated Compose/browser                        |
| P01-T05 | Helm fresh install and upgrade preserve same-origin API/socket/media access and shared cluster resources                                             | Actual qualified Kubernetes/browser             |
| P01-T06 | Migration failure, retry and concurrent attempts cannot activate incompatible code or replay applied migrations                                      | Native database plus task/Job                   |
| P01-T07 | Database backup restores data with matching artifacts; failed new backup preserves the last usable recovery set                                      | Isolated native restore                         |
| P01-T08 | Collector absent/unreachable still permits startup, useful logs, health and bounded shutdown                                                         | Application/deployment                          |
| P01-T09 | Public image pull, digest promotion, release manifest and provenance match tested artifacts                                                          | Release pipeline                                |
| P01-T10 | No active npm/old-bootstrap/obsolete-routing consumer remains; generated documentation is current                                                    | Dependency/reference scan and generation checks |
| P01-T11 | Deterministic renders have unique names, valid values/relationships and only intended resources; disabled/external paths do not leak shared CRDs     | Shared lint plus native Helm scenarios          |
| P01-T12 | Public runtime settings reach the immutable frontend artifact; configuration and documented Secret rotation take effect without exposing credentials | Built application/browser plus deployment       |
| P01-T13 | Role RBAC/security settings and network policy permit required traffic and deny the documented unwanted traffic                                      | Actual Kubernetes with enforcing CNI            |
| P01-T14 | Application uninstall/reinstall preserves and reconnects documented retained data and leaves shared cluster resources intact                         | Isolated previous/current chart lifecycle       |

P01-T02 also requires the real architecture-checker fixtures and complete package coverage. P01-T01/T03 must prove each executable role builds and starts from its packaged dependency closure, with no parent-directory or development dependency fallback. Verify that every source/test/output belongs to exactly one package and that `application/backend/` remains only a grouping directory. These are additions to the existing outcomes, not permission to add a parallel test framework.

Run the new root commands, existing relevant browser smoke, image checks and actual Compose/Helm exercises. Record exact versions, commands, timings and artifact digests in the PR; render-only Helm checks are insufficient for P01-T05/T06.

## Merge and handoff

- [ ] Owner validated P01-A/N/B/G/I/R and the additional P01-H/V/C/S/L/Q chart choices; the implementation uses those selections.
- [ ] P01-T01 through P01-T14 have evidence or a justified existing-test mapping; no required check is merely planned.
- [ ] One complete PR contains code, manifests, migrations/operations, removal and generated docs; required CI passes on its final commit.
- [ ] Phase 02 consumes the workspace, image/task identities and release contract without replacing them.
- [ ] No Drizzle port of legacy credentials/gameplay, future-role scaffold or unused abstraction was introduced.
- [ ] The replacement chart, values contract, prerequisite ownership and release tests are complete; old chart implementations and superseded consumers are removed.

Implementation references: [pnpm workspaces](https://pnpm.io/workspaces), [pnpm deploy](https://pnpm.io/cli/deploy), [DHI usage](https://docs.docker.com/dhi/how-to/use/). These document available mechanisms; actual Pleey packaging is qualified by this phase.
