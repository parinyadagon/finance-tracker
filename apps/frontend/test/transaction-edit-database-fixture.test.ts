import { expect, it, vi } from "vitest";
import { openFT13Database } from "@/test/e2e/transaction-edit-database-fixture";

it("opens only the explicitly selected local Preview database through the existing identity checks", () => {
  const run = vi.fn().mockReturnValueOnce("abcdef123456")
    .mockReturnValueOnce(JSON.stringify({ "com.docker.compose.project": "finance-tracker-backend", "com.docker.compose.service": "postgres-preview" }))
    .mockReturnValueOnce("finance_preview").mockReturnValueOnce("7");
  const db = openFT13Database("https://preview.finance-tracker.localhost", { FT13_E2E_DATABASE_FIXTURES: "1", FT13_E2E_COMPOSE_PROJECT: "finance-tracker-backend" }, run);
  expect(db.query).toBeTypeOf("function");
  expect(run).toHaveBeenCalledTimes(4);
  expect(run.mock.calls[0][0]).toContain("label=com.docker.compose.project=finance-tracker-backend");
});
