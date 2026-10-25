import { test } from "@playwright/test";
import { runReconciliationFullStackProof } from "./reconciliation-full-stack-fixture";

test.use({ timezoneId: "Asia/Bangkok", trace: "off", video: "off", screenshot: "off" });
test.describe.configure({ retries: 0, mode: "serial" });
test("FT17C owned HTTPS API PostgreSQL and browser proof", async ({ page }, info) => {
  test.skip(process.env.FT17C_E2E !== "1", "FT17C_E2E=1 opts into the C-only fixture");
  test.setTimeout(480_000);
  await runReconciliationFullStackProof({ page, info });
});
