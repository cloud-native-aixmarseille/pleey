import { defineConfig } from "vitest/config";

export default defineConfig({
  ssr: { resolve: { conditions: ["pleey-source", "node", "development"] } },
  test: { setupFiles: ["../scripts/backend-vitest-setup.mjs"], include: ["contracts/**/*.spec.ts"], environment: "node" },
});
