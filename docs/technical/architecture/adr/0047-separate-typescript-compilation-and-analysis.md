# ADR 0047: Separate TypeScript compilation and analysis

- Status: Proposed
- Proposed date: 2027-01-01
- Accepted date: N/A

## Context

The workspace uses the TypeScript CLI to build and typecheck packages. Repository
guards also parse source, resolve symbols and query the JavaScript language service.
The [TypeScript 7.1 API](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/)
has different entrypoints and a different object model. The HTTP package runs
[Nest CLI](https://registry.npmjs.org/@nestjs/cli/12.1.0) and supplies a required
[TypeScript peer for its auth adapter](https://registry.npmjs.org/@thallesp/nestjs-better-auth/2.8.1).

## Decision Drivers

- Preserve the architecture checks, documentation generator and HTTP build.
- Use the native compiler wherever the CLI is the only required interface.
- Keep package resolution explicit and enforce peer compatibility.

## Considered Options

- Keeping every package on TypeScript 6 would tie independent builds to the
  language service used by the guards.
- Moving every package to TypeScript 7 would violate the HTTP peer range and
  require replacing the current language service integration.
- Using workspace-local compilers lets the scripts import their own API from
  the root. Microsoft supports [running the compilers side by side](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/).

## Decision

Use TypeScript 7 for packages that invoke the CLI directly. Keep TypeScript 6
in the HTTP package and at the workspace root. Resolve the compiler API from
the scripts' own imports, independently of the package being inspected.

## Consequences

The lockfile contains two compiler versions. Application code shared with
HTTP and code inspected by the guards must remain readable by TypeScript 6.
Build the workspace and run the guards and guide generator together to check
both consumers. Revisit each remaining constraint when its upstream API or
peer range changes.
