import { verifyControlPresentation } from "./control-presentation-fixture";
import { chooseTime, chooseOption } from "./controls";
import { expect, type Page, type Request, type TestInfo } from "@playwright/test";
import type { AccountSummaryResponse, ExpenseResponse, TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { resolveAPIRequestTarget } from "./request-target";
import { postExpense, readExpenseState } from "./expense-validation-fixture";

// Reuse the authenticated session so Auth rate-limit assertions stay unchanged.
type ExpenseAttempt = { key: string | undefined; body: string | null };

export async function verifyExpense(page: Page, testInfo: TestInfo) {
  const suffix = Date.now().toString(36);
  const accountName = `บัญชีรายจ่าย ${suffix}`;
  const note = `รายจ่ายตรวจรับ ${suffix}`;
  await page.goto("/settings/accounts");
  await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
  await page.getByLabel("ชื่อบัญชี").fill(accountName);
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)").fill("1,150.75");
  const accountResponse = page.waitForResponse((response) => response.url().endsWith("/api/accounts") && response.request().method() === "POST");
  await page.getByRole("button", { name: "เพิ่มบัญชี", exact: true }).click();
  const response = await accountResponse;
  expect(response.status()).toBe(201);
  const created: AccountSummaryResponse = await response.json();
  const before: AccountSummaryResponse[] = await page.evaluate(async () => await (await fetch("/api/accounts", { cache: "no-store" })).json());

  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
  await page.getByRole("tab", { name: "รายจ่าย", exact: true }).click();
  await expect(page.getByRole("heading", { name: "เพิ่มรายจ่าย", exact: true })).toBeVisible();
  const account = page.getByLabel("บัญชีต้นทาง");
  const category = page.getByLabel("หมวดรายจ่าย");
  const amount = page.getByLabel("จำนวนเงิน (บาท)");
  const submit = page.getByRole("button", { name: "บันทึกรายจ่าย", exact: true });
  const invalidRequests: string[] = [];
  const recordInvalidRequest = (request: Request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/transactions/expense")) {
      invalidRequests.push(request.url());
    }
  };
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute("inputmode", "decimal");
  await chooseOption(page, account, created.id);
  const categoryId = await chooseOption(page, category, { index: 1 });
  page.on("request", recordInvalidRequest);
  try {
    await amount.fill("0");
    await submit.click();
    await expect(amount).toBeFocused();
    await expect(amount).toHaveAttribute("aria-invalid", "true");
    expect(invalidRequests).toHaveLength(0);
  } finally {
    page.off("request", recordInvalidRequest);
  }
  await amount.fill("250.25");
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)").fill(note);

  const timeTrigger = page.getByLabel("เวลา (Asia/Bangkok)", { exact: true });
  const initialTime = await timeTrigger.inputValue();
  expect(initialTime).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const defaultInstant = new Date(`${today}T${initialTime}+07:00`).getTime();
  expect(Math.abs(Date.now() - defaultInstant)).toBeLessThan(60_000);
  const chosenTime = `${initialTime.slice(0, 5)}:13`;
  await chooseTime(page, timeTrigger, chosenTime);

  await verifyControlPresentation(page, testInfo, "expense", ["บัญชีต้นทาง", "หมวดรายจ่าย"], "วันที่ (Asia/Bangkok)", "เลือกวันที่ธุรกรรม");

  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  const attempts: ExpenseAttempt[] = [];
  const results: ExpenseResponse[] = [];
  await page.route("**/api/transactions/expense", async (route) => {
    const headers = await route.request().allHeaders();
    attempts.push({ key: headers["idempotency-key"], body: route.request().postData() });
    const result = await route.fetch({ url: `${target.baseURL}/api/transactions/expense`, headers: { ...headers, Host: target.host } });
    expect(result.status()).toBe(201);
    results.push(await result.json());
    if (attempts.length === 1) await route.abort("failed");
    else await route.fulfill({ response: result });
  });
  try {
    await submit.click();
    await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
    await expect(amount).toBeDisabled();
    expect(attempts).toHaveLength(1);
    await page.getByRole("link", { name: "รายการ", exact: true }).click();
    await expect(page.getByRole("heading", { name: "รายการธุรกรรม", exact: true })).toBeVisible();
    await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
    await page.getByRole("tab", { name: "รายจ่าย", exact: true }).click();
    await expect(amount).toHaveValue("250.25");
    await expect(amount).toBeDisabled();
    await expect(page.getByLabel("หมายเหตุ (ไม่บังคับ)")).toHaveValue(note);
    expect(attempts).toHaveLength(1);
    await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true }).click();
    await expect(page.getByText("บันทึกรายจ่ายแล้ว", { exact: true })).toBeVisible();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(results[1]).toEqual(results[0]);
    await expect(page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: accountName, exact: true }) }).getByText("฿900.50", { exact: true })).toBeVisible();
    await expect(page.locator('[data-slot="card"]').filter({ hasText: note })).toHaveCount(1);
  } finally {
    await page.unroute("**/api/transactions/expense");
  }

  const committed = await readExpenseState(page);
  const body = JSON.parse(attempts[0].body!);
  const conflict = await postExpense(page, { ...body, amountMinor: "1" }, attempts[0].key!);
  expect(conflict).toMatchObject({ status: 409, payload: { code: "IDEMPOTENCY_CONFLICT" } });
  for (const invalid of [
    { field: "amountMinor", value: "0" },
    { field: "occurredAt", value: "2026-01-01T00:00:00Z" },
    { field: "occurredAt", value: new Date(Date.now() + 10 * 60 * 1000).toISOString() },
  ]) {
    const rejected = await postExpense(page, { ...body, [invalid.field]: invalid.value }, `invalid-${crypto.randomUUID()}`);
    expect(rejected).toMatchObject({ status: 422, payload: { code: "VALIDATION_ERROR", fieldErrors: { [invalid.field]: ["invalid"] } } });
  }
  expect(await readExpenseState(page)).toEqual(committed);
  await page.reload();
  const balance = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: accountName, exact: true }) });
  await expect(balance.getByText("฿900.50", { exact: true })).toBeVisible();
  const savedRow = page.locator('[data-slot="card"]').filter({ hasText: note });
  await expect(savedRow).toHaveCount(1);
  await expect(savedRow.getByText("−฿250.25", { exact: true })).toBeVisible();
  const saved = await readExpenseState(page);
  expect(saved.accounts.find(({ id }) => id === created.id)).toMatchObject({ balanceMinor: "90050", hasBeenUsed: true });
  expect(saved.recent.filter(({ sourceAccountId }) => sourceAccountId === created.id)).toEqual([
    expect.objectContaining({ id: results[0].id, type: "expense", amountMinor: "25025", sourceAccountId: created.id, categoryId, note }),
  ]);
  await expect(account.locator('[data-slot="select-value"]')).toHaveText(accountName);
  await expect(category.locator('[data-slot="select-value"]')).toHaveText("เลือกหมวดรายจ่าย");
  await category.click();
  await expect(page.getByRole("option").nth(1)).toHaveAttribute("data-value", categoryId);
  await page.keyboard.press("Escape");
  await chooseOption(page, category, categoryId);
  await amount.fill("1000.00");
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)").fill(`${note} ยอดติดลบ`);
  const negativeResponse = page.waitForResponse((response) => response.url().endsWith("/api/transactions/expense") && response.request().method() === "POST");
  await submit.click();
  const negative = await negativeResponse;
  expect(negative.status()).toBe(201);
  const negativeResult: ExpenseResponse = await negative.json();
  await expect(page.getByText("บันทึกรายจ่ายแล้ว", { exact: true })).toBeVisible();
  await expect(balance.getByText("−฿99.50", { exact: true })).toBeVisible();
  await expect(balance.getByText(/คำเตือน: ยอดติดลบ/)).toBeVisible();
  await page.reload();
  await expect(balance.getByText("−฿99.50", { exact: true })).toBeVisible();
  await expect(balance.getByText(/คำเตือน: ยอดติดลบ/)).toBeVisible();
  const negativeRow = page.locator('[data-slot="card"]').filter({ hasText: `${note} ยอดติดลบ` });
  await expect(negativeRow).toHaveCount(1);
  await expect(negativeRow.getByText("−฿1,000.00", { exact: true })).toBeVisible();
  const after: AccountSummaryResponse[] = await page.evaluate(async () => await (await fetch("/api/accounts", { cache: "no-store" })).json());
  expect(after.find(({ id }) => id === created.id)).toMatchObject({ balanceMinor: "-9950", hasBeenUsed: true });
  for (const original of before.filter(({ id }) => id !== created.id)) {
    expect(after.find(({ id }) => id === original.id)?.balanceMinor).toBe(original.balanceMinor);
  }
  const rows: TransactionSummaryResponse[] = await page.evaluate(async () => await (await fetch("/api/transactions/recent", { cache: "no-store" })).json());
  expect(rows.filter(({ sourceAccountId }) => sourceAccountId === created.id)).toHaveLength(2);
  expect(rows.filter(({ sourceAccountId }) => sourceAccountId === created.id).map(({ id }) => id).sort()).toEqual([results[0].id, negativeResult.id].sort());
  await page.getByRole("tab", { name: "รายรับ", exact: true }).click();
  await expect(page.getByRole("heading", { name: "เพิ่มรายรับ", exact: true })).toBeVisible();
  await expect(page.getByLabel("บัญชีปลายทาง").locator('[data-slot="select-value"]')).not.toHaveText(accountName);
}
