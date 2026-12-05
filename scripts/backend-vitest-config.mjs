import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function createBackendVitestConfig(configUrl) {
  const directory = dirname(fileURLToPath(configUrl));
  return {
    ssr: { resolve: { conditions: ["pleey-source", "node", "development"] } },
    test: {
      globals: true,
      // Bound concurrent WASM/database fixtures; CPU saturation must not masquerade as a protocol timeout.
      maxWorkers: 2,
      environment: "node",
      setupFiles: [fileURLToPath(new URL("./backend-vitest-setup.mjs", import.meta.url))],
      include: ["src/**/*.spec.ts", "test/**/*.spec.ts"],
      exclude: ["node_modules", "dist", "test/e2e"],
      coverage: {
        provider: "v8",
        reporter: ["text", "json", "html"],
        exclude: [
          "node_modules/**",
          "dist/**",
          "**/*.spec.ts",
          "**/*.interface.ts",
          "**/dto/**",
          "**/generated/**",
          "**/test-utils/**",
        ],
      },
    },
    resolve: {
      conditions: ["pleey-source"],
      alias: { "@": resolve(directory, "src") },
    },
  };
}
