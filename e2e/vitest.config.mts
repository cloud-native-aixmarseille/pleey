import { defineConfig } from "vitest/config";

export default defineConfig({
  ssr: { resolve: { conditions: ["pleey-source", "node", "development"] } },
  test: { include: ["contracts/**/*.spec.ts"], environment: "node" },
});
