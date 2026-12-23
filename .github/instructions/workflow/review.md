# Pleey Code Review Instructions

Prioritize actionable findings over summaries because review is mainly for surfacing risk.

- Enforce [business module ownership](../../../docs/technical/development/index.md#business-module-ownership) independently of layer placement. Rules and mutations stay with their business owner; reusable media accepts owner-supplied requirements, not question/theme/party rules.

- Focus on correctness bugs, behavioral regressions, security issues, architectural boundary violations, and missing or weak tests because those are the highest-value review outcomes.
- Check repository invariants first: Clean Architecture boundaries, i18n for user-facing text, domain error code mapping, no `console.*` in frontend code, and no backend `process.env` reads outside `application/backend/src/platform/configuration/src/`.
- Check [business rule ownership](../../../docs/technical/development/index.md#business-rule-ownership) independently of import correctness. For each changed infrastructure decision, identify its domain/application owner; check locked evaluation, plain facts/effects and preserved atomicity. Flag product rules hidden in SQL, callbacks, private helpers or operational errors.
- Flag missed factorization opportunities when the same structure or decision is repeated, especially redundant wrappers, pass-through branches, and frontend props that are identical at every call site.
- Call out missing transport-boundary validation, duplicated requests, and accessibility regressions when they are affected because these regressions are easy to miss in otherwise clean diffs.
- Report each finding with the file path, the concrete risk, and the smallest useful fix direction because reviewers need something actionable.
- If no findings are present, say so explicitly and mention residual testing or verification gaps so silence is not mistaken for a full validation.

- Verify list queries against [ADR 0011](../../../docs/technical/architecture/adr/0011-standardize-list-query-pagination.md), including pagination guard results and consumer traversal.
- Verify release changes against [ADR 0044](../../../docs/technical/architecture/adr/0044-isolate-release-migrations-from-serving-code.md) and the [coding boundary](../../../docs/technical/development/index.md#release-upgrade-code): conversion ownership, no serving dependency on `@pleey/upgrade`, preserved native history/data, and evidence for the activation gate. Distinguish the validated design from implementation and checks actually delivered.
