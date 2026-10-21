import { randomUUID } from "node:crypto";
import { test, type Page } from "@playwright/test";
import { runTransferOracle, signInTransferFixture, type TransferFixtureIdentity } from "./transfer-fixture";

test.use({ timezoneId: "Asia/Bangkok", trace: "off", video: "off", screenshot: "off" });
test.describe.configure({ retries: 0 });

test("FT16 Transfer creation, frozen recovery, six UI conversions, Delete/Undo and ownership", async ({ page, browser, baseURL }, info) => {
  test.skip(process.env.FT16_E2E !== "1", "FT16_E2E=1 opts into the dedicated HTTPS Transfer acceptance fixture");
  test.setTimeout(240_000);
  if (new URL(baseURL ?? "").origin !== "https://preview.finance-tracker.localhost") throw new Error("FT16 requires official local HTTPS Preview");
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const identity = (role: "OWNER" | "FOREIGN"): TransferFixtureIdentity => {
    const identifier = process.env[`FT16_${role}_IDENTIFIER`];
    const password = process.env[`FT16_${role}_PASSWORD`];
    if (Boolean(identifier) !== Boolean(password)) throw new Error(`Incomplete FT16 ${role} credentials`);
    return identifier && password ? { identifier, password, register: process.env[`FT16_${role}_REGISTER`] === "1" }
      : { identifier: `ft16${role.toLowerCase()[0]}${suffix}`, password: randomUUID(), register: true };
  };
  const owner = identity("OWNER"), foreign = identity("FOREIGN");
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true, timezoneId: "Asia/Bangkok" });
  const foreignPage: Page = await context.newPage();
  try {
    await signInTransferFixture(page, owner);
    await signInTransferFixture(foreignPage, foreign);
    await runTransferOracle(page, foreignPage, owner, info);
  } finally { await context.close(); }
});
