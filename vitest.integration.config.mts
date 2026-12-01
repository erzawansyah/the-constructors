import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
// Integration tests run against the local Supabase stack only (`npm run test:integration`).
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    testTimeout: 60000,
    hookTimeout: 60000,
    include: ["src/**/*.integration.test.ts"],
    // Tests share one database; never run two files at once.
    fileParallelism: false,
  },
});
