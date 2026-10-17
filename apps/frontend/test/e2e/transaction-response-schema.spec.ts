import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { isAccountList } from "@/lib/api/account";
import { isFormPreferences, isIncomeCategoryList, isExpenseCategoryList, isRecentTransactionList, isTransactionPage, isTransactionFilterOptions } from "@/features/transactions/api/contract";
import { verifyIncome } from "./income-fixture";
import { verifyExpense } from "./expense-fixture";
import { verifyTransactionList } from "./transaction-list-fixture";
import { verifyTransactionLifecycleState, verifyLifecycleSessionReset } from "./transaction-lifecycle-state-fixture";

test.use({ trace: "off", video: "off" });

test("PAR-223 generated Transaction responses preserve live create, reads, filters and lifecycle", async ({ page }, info) => {
  test.skip(process.env.PAR223_E2E !== "1", "PAR-223 uses a dedicated identity on its isolated local HTTPS origin");
  test.setTimeout(600_000);
  expect(process.env.E2E_BASE_URL).toBe("https://preview.finance-tracker.localhost:8443");
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  await page.goto("/sign-up");
  await expect.poll(async () => {
    await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
    return page.getByLabel("ชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(`par223_${suffix}`);
  await page.getByLabel("อีเมล", { exact: true }).fill(`par223-${suffix}@example.com`);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill("par223-local-proof-password-1234");
  await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill("par223-local-proof-password-1234");
  const registration = page.waitForResponse(response => response.url().endsWith("/api/auth/sign-up") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
  expect((await registration).status()).toBe(201);
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect.poll(async () => {
    await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
    return page.getByLabel("ชื่อบัญชี", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  await page.getByLabel("ชื่อบัญชี", { exact: true }).fill("PAR-223 isolated account");
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)", { exact: true }).fill("1000.00");
  const onboarding = page.waitForResponse(response => response.url().endsWith("/api/onboarding/complete") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
  expect((await onboarding).status()).toBe(201);
  await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();

  await verifyIncome(page, info);
  await verifyExpense(page, info);
  await verifyTransactionList(page, info);
  await page.screenshot({ path: info.outputPath("par-223-filtered-list.png"), fullPage: true });
  const readers: Record<string, (value: unknown) => boolean> = {
    "/api/accounts": isAccountList,
    "/api/categories/income": isIncomeCategoryList,
    "/api/categories/expense": isExpenseCategoryList,
    "/api/transactions/recent": isRecentTransactionList,
    "/api/transactions?page=1&pageSize=100": isTransactionPage,
    "/api/transactions/filter-options": isTransactionFilterOptions,
    "/api/transactions/form-preferences?type=income": isFormPreferences,
    "/api/transactions/form-preferences?type=expense": isFormPreferences,
  };
  const results = [];
  for (const [path, validate] of Object.entries(readers)) {
    const result = await page.evaluate(async path => {
      const response = await fetch(path, { cache: "no-store" });
      const payload: unknown = await response.json();
      return { status: response.status, payload };
    }, path);
    expect(result.status, path).toBe(200);
    expect(validate(result.payload), path).toBe(true);
    results.push({ path, status: result.status, valid: true });
  }
  await verifyTransactionLifecycleState(page, info);
  await page.screenshot({ path: info.outputPath("par-223-lifecycle.png"), fullPage: true });
  await verifyLifecycleSessionReset(page, info);
  await expect(page).toHaveURL(/\/login$/);
  expect(failures).toEqual([]);
  await info.attach("par-223-live-response-readers", { body: JSON.stringify({ results, failures }, null, 2), contentType: "application/json" });
});
