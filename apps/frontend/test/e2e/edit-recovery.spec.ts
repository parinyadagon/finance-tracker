import { expect, test } from "@playwright/test";
import { verifyTransactionEdit } from "./transaction-edit-fixture";
import { postExpense, readExpenseState } from "./expense-validation-fixture";

test("preserves Edit recovery and retries a failed view refresh without another mutation", async ({ context, page }, info) => {
  test.skip(process.env.PAR211_E2E !== "1", "PAR-211 creates a dedicated local test user");
  test.setTimeout(120_000);
  const web = process.env.E2E_WEB_OVERRIDE;
  if (web) {
    const origin = new URL(web);
    if (origin.hostname !== "127.0.0.1") throw new Error("E2E_WEB_OVERRIDE must use a local server");
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) { await route.continue(); return; }
      const target = new URL(`${url.pathname}${url.search}`, origin);
      const response = await route.fetch({ url: target.href, headers: { ...route.request().headers(), Host: url.host } });
      await route.fulfill({ response });
    });
  }
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const suffix = Date.now().toString(36);
  await page.goto("/sign-up");
  await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
  await expect(page.getByLabel("ชื่อผู้ใช้", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(`ref02_${suffix}`);
  await page.getByLabel("อีเมล", { exact: true }).fill(`ref02-${suffix}@example.com`);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill("ref02-test-password-1234");
  await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill("ref02-test-password-1234");
  const registration = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
  expect((await registration).status()).toBe(201);
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
  await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("ชื่อบัญชี", { exact: true }).fill("PAR-211 test account");
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)", { exact: true }).fill("1000.00");
  await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
  await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
  await verifyTransactionEdit(page, info);

  const state = await readExpenseState(page);
  const created = await postExpense(page, { sourceAccountId: state.accounts[0].id, categoryId: state.categories[0].id, amountMinor: "100", occurredAt: new Date().toISOString(), note: `REF02-${suffix}` }, `ref02-${crypto.randomUUID()}`);
  expect(created.status).toBe(201);
  const id: string = created.payload.id;
  const returnTo = "/transactions?page=1&type=expense";
  await page.goto(`/transactions/${id}/edit?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("heading", { name: "แก้ไขธุรกรรม", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด", exact: true }).click();
  await expect(page.getByText(/ตรวจแล้วข้อมูลยังเป็น version เดิม/)).toBeVisible();
  let patches = 0, invalidations = 0;
  page.on("request", (request) => { if (request.method() === "PATCH" && new URL(request.url()).pathname === `/api/transactions/${id}`) patches++; });
  await page.route("**/transactions/**", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) {
      invalidations++;
      if (invalidations === 1) { await route.fulfill({ status: 503, body: "controlled refresh failure" }); return; }
    }
    await route.fallback();
  });
  await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("2.50");
  await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("2.50");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
  await expect(page.getByText(/บันทึกสำเร็จ แต่โหลดรายการล่าสุดไม่ได้/)).toBeVisible();
  await expect(page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true })).toBeDisabled();
  await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("2.50");
  await expect(page.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด", exact: true })).toHaveCount(0);
  const draftBeforeRetry = await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).inputValue();
  await page.getByRole("main").screenshot({ path: info.outputPath("saved-refresh-failure.png") });
  await page.getByRole("button", { name: "ลองกลับรายการอีกครั้ง", exact: true }).click();
  await expect(page).toHaveURL(new URL(returnTo, page.url()).href);
  expect(patches).toBe(1);
  expect(invalidations).toBe(2);
  const result = await page.evaluate(async (transactionId) => {
    const response = await fetch(`/api/transactions/${transactionId}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Detail read failed: ${response.status}`);
    return response.json();
  }, id);
  expect(result).toMatchObject({ id, version: 2, amountMinor: "250" });
  expect(errors).toEqual([]);
  await page.getByRole("main").screenshot({ path: info.outputPath("saved-refresh-recovered.png") });
  const returned = new URL(page.url());
  await info.attach("ref02-redacted-evidence", { contentType: "application/json", body: Buffer.from(JSON.stringify({
    recordedAt: new Date().toISOString(), coreEditFixture: "completed", draftBeforeRetry,
    patches, invalidations, persistedVersion: result.version, persistedAmountMinor: result.amountMinor,
    returnTo: `${returned.pathname}${returned.search}`, pageErrors: errors.length,
  }, null, 2)) });
});
