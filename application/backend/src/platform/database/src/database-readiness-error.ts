// Startup failures are deployment diagnostics, not user-facing business errors.
export class DatabaseReadinessError extends Error {}
