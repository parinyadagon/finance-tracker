import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": "/test/server-only.ts" },
  },
  test: {
    environment: "jsdom",
    maxWorkers: process.env.CI ? 1 : 2,
    environmentOptions: {
      jsdom: { url: "http://localhost/" },
    },
    exclude: ["test/e2e/**", "test-results/**", "node_modules/**", ".next/**"],
    setupFiles: ["./test/setup.ts"],
  },
});
