---
name: "Pleey Unit Test Rules"
description: "Use when working on Pleey unit or integration Vitest files under application/, including the upgrade package."
applyTo: "application/**/*.{spec,test}.{ts,tsx,js,jsx,mts,cts}"
---

# Pleey unit test rules

Use `docs/technical/development/backend/tooling-and-testing.md`, `docs/technical/development/frontend/tooling-and-testing.md`, and `docs/technical/development/index.md` for the broader testing model. This file only captures high-signal test rules shared across the applications.

- Enforce [business module ownership](../../../docs/technical/development/index.md#business-module-ownership) independently of layer placement. Rules and mutations stay with their business owner; reusable media accepts owner-supplied requirements, not question/theme/party rules.

- Follow [business rule ownership](../../../docs/technical/development/index.md#business-rule-ownership): exercise core decisions with plain fixtures, and reuse adapter integration coverage for locking, native error mapping and atomic effects. Add cases only for a distinct uncovered failure.
- Use Vitest, not Jest, because the repository test runner, setup files, and helpers are built around Vitest.
- Keep tests deterministic and structured as arrange, act, then assert because that keeps failures easy to debug.
- Colocate unit tests with source code unless the repository already uses a dedicated integration location because nearby tests are easier to maintain.
- Keep Arrange explicit inside each test when practical; avoid `beforeEach` and `afterEach` in colocated spec files because they hide the setup that matters for a failing example.
- For backend error assertions, prefer a single `await expect(...).rejects.toThrow(ERROR_CODE)` because running the same logic twice can hide stateful defects.
- Do not define inline `create*Fixture` or `create*Mock` helpers inside spec files. Shared setup belongs in `src/test-utils/` so defaults and doubles stay consistent across suites.
- Prefer fixture defaults and override only the fields relevant to the scenario under test.
- Follow [release upgrade test ownership](../../../docs/technical/development/index.md#release-upgrade-code): keep historical conversion fixtures and provenance/retry/data-preservation cases in `@pleey/upgrade`; current application fixtures use the current representation. Move sufficient existing coverage rather than duplicating it or dropping supported recovery cases.
- Avoid overlapping assertions for the same execution path. Each test should prove one behavior, not re-prove the same failure with multiple async expectation chains.
- Mock exact frontend import paths for auth, organization, and game contexts because route and provider tests depend on path identity.
- Use the existing frontend provider wrappers for screen tests because presentation components rely on UI and DI context.
- Avoid real network, realtime, or database dependencies in unit tests unless the goal is explicitly to exercise an integration boundary because those dependencies make tests slower and flakier.

Preferred assertion:

```ts
await expect(useCase.execute(command)).rejects.toThrow(ERROR_CODE);
```
