import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  resolve: {
    alias: { "server-only": "/test/server-only.ts" },
  },
  test: {
    environment: "jsdom",
    // Bound CPU-heavy portalled controls and HTTP replay tests on small CI runners.
    maxWorkers: 2,
    environmentOptions: {
      jsdom: { url: "http://localhost/" },
    },
    exclude: ["test/e2e/**", "test-results/**", "node_modules/**", ".next/**"],
    setupFiles: ["./test/setup.ts"],
  },
});
