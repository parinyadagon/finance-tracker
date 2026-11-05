import { test } from "@playwright/test";
import { runAccountLifecycleProof } from "./account-lifecycle-fixture";
import { runArchivedHistoryJourneys, runOwnershipJourneys, runRecoverySelectorReadJourneys } from "./account-lifecycle-c-journeys";

test.use({ timezoneId: "Asia/Bangkok", actionTimeout: 10_000, navigationTimeout: 30_000, trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0, mode: "serial" });
test("FT18B owned lifecycle HTTPS API PostgreSQL and browser proof", async ({ page }, info) => {
  test.skip(process.env.FT18B_E2E !== "1", "FT18B_E2E=1 enables owned Preview fixtures");
  test.setTimeout(600_000);
  await runAccountLifecycleProof({ page, info });
});

test("FT18C genuine cross-owner privacy and missing controls", async ({ browser }, info) => {
  test.skip(process.env.FT18B_E2E !== "1", "FT18B_E2E=1 enables the bound owned Preview fixture");
  test.setTimeout(600_000);
  await runOwnershipJourneys(browser, info);
});

test("FT18C archived conversions history and Delete Undo", async ({ browser }, info) => {
  test.skip(process.env.FT18B_E2E !== "1", "FT18B_E2E=1 enables the bound owned Preview fixture");
  test.setTimeout(600_000);
  await runArchivedHistoryJourneys(browser, info);
});

test("FT18C recovery last-active selectors and admitted reads", async ({ browser }, info) => {
  test.skip(process.env.FT18B_E2E !== "1", "FT18B_E2E=1 enables the bound owned Preview fixture");
  test.setTimeout(600_000);
  await runRecoverySelectorReadJourneys(browser, info);
});
