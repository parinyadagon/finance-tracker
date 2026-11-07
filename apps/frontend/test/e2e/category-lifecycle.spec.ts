import { test, expect } from "@playwright/test";
import { bindCategoryFixture } from "./category-lifecycle-fixture";
import { runCategoryJourneys } from "./category-lifecycle-journeys";
test.use({ timezoneId: "Asia/Bangkok", actionTimeout: 10_000, navigationTimeout: 30_000, trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0, mode: "serial" });
test("FT19B owned Category lifecycle API PostgreSQL browser proof", async ({ page, browser }, info) => {
  test.skip(process.env.FT19B_E2E !== "1", "FT19B_E2E=1 enables explicit bound Preview fixture"); test.setTimeout(600_000);
  const fixture = bindCategoryFixture(info); const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.name));
  expect(browser.browserType().name()).toBe("chromium"); fixture.record("fixture.runner", { browser: browser.browserType().name(), retries: info.retry, workers: info.config.workers, automaticCaptures: false }, "fixture-isolation");
  const unexpectedConsole: string[] = []; let expectedNetworkErrors = 0;
  page.on("console", (message) => { if (message.type() !== "error" && message.type() !== "warning") return; if (/Failed to load resource:.*(?:net::ERR_FAILED|status of (?:401|404|409|422|503))/.test(message.text())) expectedNetworkErrors++; else unexpectedConsole.push(message.type()); });
  let failure: string | null = null, cleanup: string | null = null;
  try {
    await runCategoryJourneys(fixture, page, browser);
    for (const scenario of ["TC-B01.settings-groups", "TC-B02.create-edit-reload", "TC-B03.system-and-seeded", "TC-B04.archive-history", "TC-B05.collision-rename-unarchive", "TC-B06.delete-eligibility", "TC-B07.two-context-conflict", "TC-B08.read-only-retry", "TC-B08.commit-then-loss", "TC-B10.remote-archive-transaction-draft", "TC-B11.transfer-adjustment-controls"]) expect(fixture.checks.some((check) => check.scenario === scenario), scenario).toBe(true);
    expect(fixture.checks.filter((check) => check.scenario.startsWith("TC-B12.")).length).toBe(10); expect(fixture.screenshots).toHaveLength(32);
    expect(errors).toEqual([]); expect(unexpectedConsole).toEqual([]); await expect(page.locator("nextjs-portal")).toHaveCount(0);
    fixture.record("TC-B12.console-overlay", { pageErrors: errors.length, unexpectedConsole: unexpectedConsole.length, expectedNetworkErrors, frameworkOverlay: false });
  } catch (error) { failure = error instanceof Error ? error.message : "proof failed"; throw error; }
  finally {
    try {
      if (failure && process.env.FT19B_RETAIN_FAILURE === "1" && await fixture.retainFailure()) cleanup = "retained-for-resume";
      else await fixture.cleanup();
    } catch (error) { cleanup = error instanceof Error ? error.message : "cleanup failed"; }
    fixture.report(info, failure, cleanup); if (cleanup && !failure) throw new Error(cleanup);
  }
});
