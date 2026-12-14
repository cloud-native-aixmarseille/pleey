# Frontend Development

`application/frontend/` - React, Vite, Inversify and Vitest. Supported versions are pinned in the workspace manifests.

This reference documents the current approved frontend state only. Update it in the same change as any frontend behavior, contract, tooling, or UI pattern change. Do not preserve superseded, transitional, or compatibility guidance here.

## Sections

- [Tooling and testing](./tooling-and-testing.md)
- [Application patterns](./application-patterns.md)
- [Standards and pagination](./standards.md)

## Shared domain package

Follow the canonical [shared domain package workflow](../index.md#shared-domain-package)
for `@pleey/domain` extraction and validation. Import shared contracts directly
from their feature entry point and map generated GraphQL or Colyseus values at
the infrastructure boundary. Shared frontend types describe public data; they
must not bypass authenticated access, signed media renewal or server-produced
permission decisions.

## Resource permissions

Use [ADR 0014](../../architecture/adr/0014-unify-resource-scoped-permissions.md)
for server decisions, localized disabled-action reasons, and access refresh.

## End user documentation

The [optional installation flow](../../architecture/adr/0036-add-an-installable-pwa-with-conservative-updates.md)
shares the normal application bootstrap, server identity and safe reload rules.
Keep the public launch route independent of the current party and verify
[installed behavior](../../deployment/qualification.md#installed-application)
when changing navigation, browser lifecycle or release compatibility.

See [guide authoring, generation and validation](./user-guides.md).
