import { createAppEnvironmentFixture } from "@pleey/backend-configuration/testing";

// Test tooling supplies explicit runtime values; real database availability remains opt-in.
process.env.NODE_ENV = "test";
for (const [name, value] of Object.entries(createAppEnvironmentFixture())) {
  if (name !== "DATABASE_URL" && process.env[name] === undefined && process.env[`${name}_FILE`] === undefined) {
    process.env[name] = value;
  }
}

// Native fixtures create isolated databases using only PLEEY_TEST_DATABASE_URL.
// Never derive a database target from a developer's runtime credentials.
