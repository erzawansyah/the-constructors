import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    // Default stays `node`. Component tests opt in to a DOM per file with
    // a `// @vitest-environment jsdom` comment at the top of the file.
    environment: "node",
    testTimeout: 30000,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "landing/**/*.test.ts"],
    // Integration tests need the local Supabase stack: `npm run test:integration`.
    exclude: ["**/node_modules/**", "src/**/*.integration.test.ts"],
  },
});
