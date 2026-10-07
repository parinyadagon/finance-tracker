import { expect, it, vi } from "vitest";
import { openFT14Database } from "@/test/e2e/transaction-lifecycle-database-fixture";
const origin = "https://preview.finance-tracker.localhost";
it("refuses missing opt-in, inferred project, and external targets before any SQL", () => {
  const run = vi.fn();
  for (const env of [{}, { FT14_E2E_DATABASE_FIXTURES: "1", COMPOSE_PROJECT_NAME: "finance-tracker-backend" }, { FT14_E2E_DATABASE_FIXTURES: "1", FT14_E2E_COMPOSE_PROJECT: "production" }]) expect(() => openFT14Database(origin, env, run)).toThrow();
  expect(() => openFT14Database("https://example.com", { FT14_E2E_DATABASE_FIXTURES: "1", FT14_E2E_COMPOSE_PROJECT: "finance-tracker-backend" }, run)).toThrow();
  expect(run).not.toHaveBeenCalled();
});
it("requires exactly the current schema after checking container and database identity", () => {
  const run = vi.fn().mockReturnValueOnce("abcdef123456").mockReturnValueOnce(JSON.stringify({ "com.docker.compose.project": "finance-tracker-backend", "com.docker.compose.service": "postgres-preview" })).mockReturnValueOnce("finance_preview").mockReturnValueOnce("8");
  expect(openFT14Database(origin, { FT14_E2E_DATABASE_FIXTURES: "1", FT14_E2E_COMPOSE_PROJECT: "finance-tracker-backend" }, run).query).toBeTypeOf("function");
  expect(run).toHaveBeenCalledTimes(4);
});
