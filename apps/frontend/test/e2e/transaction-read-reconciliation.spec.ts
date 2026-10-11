import { test } from "@playwright/test";
import { loginReconciliationFixture, verifyTransactionReadReconciliation } from "./transaction-read-reconciliation-fixture";

test.use({ viewport: { width: 390, height: 844 }, screenshot: "off", trace: "off", video: "off" });

test("REF-05 bounded deletion reconciliation on real HTTPS Preview", async ({ page, baseURL }, info) => {
  test.skip(process.env.REF05_E2E !== "1", "REF05_E2E=1 opts into the dedicated local fixture");
  test.setTimeout(120000);
  if (new URL(baseURL ?? "https://preview.finance-tracker.localhost").origin !== "https://preview.finance-tracker.localhost") throw new Error("REF-05 requires local HTTPS Preview");
  const username = process.env.REF05_E2E_USERNAME;
  const password = process.env.REF05_E2E_PASSWORD;
  if (!username || !password) throw new Error("REF-05 requires the existing dedicated fixture credentials");
  await loginReconciliationFixture(page, username, password);
  await verifyTransactionReadReconciliation(page, info);
});
