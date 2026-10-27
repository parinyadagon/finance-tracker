import { test } from "@playwright/test";
import { runAccountLifecycleProof } from "./account-lifecycle-fixture";

test.use({ timezoneId: "Asia/Bangkok", actionTimeout: 10_000, navigationTimeout: 30_000, trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0, mode: "serial" });
test("FT18B owned lifecycle HTTPS API PostgreSQL and browser proof", async ({ page }, info) => {
  test.skip(process.env.FT18B_E2E !== "1", "FT18B_E2E=1 enables owned Preview fixtures");
  test.setTimeout(600_000);
  await runAccountLifecycleProof({ page, info });
});
