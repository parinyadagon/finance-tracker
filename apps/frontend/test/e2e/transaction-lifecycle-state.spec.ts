import { expect, test } from "@playwright/test";
import { verifyTransactionLifecycleState, verifyLifecycleSessionReset } from "./transaction-lifecycle-state-fixture";

test.use({ trace: "off", video: "off" });

test("PAR-212 scoped production browser acceptance", async ({ page }, info) => {
  test.setTimeout(120000);
  const username = process.env.REF03_E2E_USERNAME;
  const password = process.env.REF03_E2E_PASSWORD;
  test.skip(!username || !password, "Requires a dedicated local test identity with an account and Income category");
  if (!username || !password) throw new Error("Missing lifecycle test identity");
  await page.goto("/login");
  await expect.poll(async () => {
    await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
    return page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  await page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true }).fill(username);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  const login = page.waitForResponse((response) => response.url().endsWith("/api/auth/login") && response.request().method() === "POST");
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  expect((await login).status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/transactions");
  await verifyTransactionLifecycleState(page, info);
  await verifyLifecycleSessionReset(page, info);
  await page.screenshot({ path: info.outputPath("ref03-session-reset.png") });
});
