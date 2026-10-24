import { test } from "@playwright/test";
import { runReconciliationProof, signInReconciliationFixture } from "./reconciliation-fixture";

test.use({ timezoneId: "Asia/Bangkok", trace: "off", video: "off", screenshot: "off" });
test.describe.configure({ retries: 0 });
test("FT17B real HTTPS reconciliation, retained recovery, reason editor and responsive states", async ({ page, baseURL }, info) => {
  test.skip(process.env.FT17_E2E !== "1", "FT17_E2E=1 opts into the isolated HTTPS reconciliation fixture");
  test.setTimeout(240_000);
  if (new URL(baseURL ?? "").origin !== "https://preview.finance-tracker.localhost") throw new Error("FT17 requires official HTTPS Preview");
  const identity = await signInReconciliationFixture(page);
  await runReconciliationProof(page, identity, info);
});
