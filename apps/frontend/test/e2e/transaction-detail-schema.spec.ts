import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Request, type Response } from "@playwright/test";
import type { CreateIncomeRequest, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { isTransactionDetail } from "@/lib/api/transaction";
import { isAccountList } from "@/lib/api/account";
import { isIncomeCategoryList, isIncomeResponse } from "@/features/transactions/api/contract";
import { verifyTransactionEdit } from "./transaction-edit-fixture";
import { verifyTransactionLifecycleState, verifyLifecycleSessionReset } from "./transaction-lifecycle-state-fixture";

test.use({ trace: "off", video: "off" });

async function read(page: Page, path: string) {
  return page.evaluate(async (path) => {
    const response = await fetch(path, { cache: "no-store" });
    const payload: unknown = await response.json();
    return { status: response.status, payload };
  }, path);
}

async function readDetail(page: Page, id: string) {
  const result = await read(page, `/api/transactions/${id}`);
  expect(result.status).toBe(200);
  if (!isTransactionDetail(result.payload)) throw new Error("Live Detail response failed generated validation");
  expect(result.payload.id).toBe(id);
  return result.payload;
}

async function mutate(page: Page, path: string, body: CreateIncomeRequest | UpdateTransactionRequest, key?: string) {
  return page.evaluate(async ({ path, body, key }) => {
    const csrf = await fetch("/api/auth/csrf", { cache: "no-store" });
    if (!csrf.ok) throw new Error(`CSRF bootstrap failed: ${csrf.status}`);
    const { token } = await csrf.json();
    const response = await fetch(path, {
      method: key ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token, ...(key ? { "Idempotency-Key": key } : {}) },
      body: JSON.stringify(body),
    });
    const payload: unknown = await response.json();
    return { status: response.status, payload };
  }, { path, body, key });
}

test("PAR-222 live generated Detail supports Expense/Income edit, stale conflict and Delete/Undo recovery", async ({ page }, info) => {
  test.skip(process.env.PAR222_E2E !== "1", "PAR-222 creates a dedicated identity on the isolated local Preview");
  test.setTimeout(180_000);
  const origin = process.env.E2E_BASE_URL;
  if (origin !== "https://preview.finance-tracker.localhost:8442") throw new Error("PAR-222 requires its isolated Preview origin on port 8442");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  await page.goto("/sign-up");
  await expect.poll(async () => {
    await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
    return page.getByLabel("ชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(`par222_${suffix}`);
  await page.getByLabel("อีเมล", { exact: true }).fill(`par222-${suffix}@example.com`);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill("par222-local-proof-password-1234");
  await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill("par222-local-proof-password-1234");
  const registration = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
  expect((await registration).status()).toBe(201);
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect.poll(async () => {
    await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
    return page.getByLabel("ชื่อบัญชี", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  await page.getByLabel("ชื่อบัญชี", { exact: true }).fill("PAR-222 isolated test account");
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)", { exact: true }).fill("1000.00");
  const onboarding = page.waitForResponse((response) => response.url().endsWith("/api/onboarding/complete") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
  expect((await onboarding).status()).toBe(201);
  await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();

  const expenseStatuses: number[] = [];
  let expenseWrites = 0;
  const countExpense = (request: Request) => {
    if (request.method() === "PATCH") expenseWrites++;
  };
  const recordExpense = (response: Response) => {
    if (response.request().method() === "PATCH") expenseStatuses.push(response.status());
  };
  page.on("request", countExpense);
  page.on("response", recordExpense);
  try { await verifyTransactionEdit(page, info); }
  finally { page.off("request", countExpense); page.off("response", recordExpense); }
  expect(expenseWrites).toBe(4);
  expect(expenseStatuses).toEqual([200, 200, 409]);

  const accounts = await read(page, "/api/accounts");
  const categories = await read(page, "/api/categories/income");
  expect(accounts.status).toBe(200); expect(categories.status).toBe(200);
  if (!isAccountList(accounts.payload) || !isIncomeCategoryList(categories.payload)) throw new Error("Invalid live reference responses");
  expect(accounts.payload).toHaveLength(1); expect(categories.payload.length).toBeGreaterThan(0);
  const command = {
    type: "income", destinationAccountId: accounts.payload[0].id, categoryId: categories.payload[0].id,
    amountMinor: "100", occurredAt: new Date().toISOString(), note: `PAR222-${suffix}`, version: 1,
  } satisfies UpdateTransactionRequest;
  const created = await mutate(page, "/api/transactions/income", {
    destinationAccountId: command.destinationAccountId, categoryId: command.categoryId,
    amountMinor: command.amountMinor, occurredAt: command.occurredAt, note: command.note,
  }, randomUUID());
  expect(created.status).toBe(201);
  if (!isIncomeResponse(created.payload)) throw new Error("Invalid live Income create response");
  const id = created.payload.id;
  expect(await readDetail(page, id)).toMatchObject({ type: "income", version: 1, amountMinor: "100" });
  const returnTo = `/transactions?search=${encodeURIComponent(command.note ?? "")}`;
  const editURL = `/transactions/${id}/edit?returnTo=${encodeURIComponent(returnTo)}`;
  await page.goto(editURL);
  const amount = page.getByLabel("จำนวนเงิน (บาท)", { exact: true });
  await expect(amount).toHaveValue("1.00");
  let incomeWrites = 0;
  const statuses: number[] = [];
  const countIncome = (request: Request) => { if (request.method() === "PATCH" && new URL(request.url()).pathname === `/api/transactions/${id}`) incomeWrites++; };
  page.on("request", countIncome);
  try {
    await amount.fill("2.00");
    const firstSave = page.waitForResponse((response) => response.url().endsWith(`/api/transactions/${id}`) && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
    statuses.push((await firstSave).status());
    expect(statuses).toEqual([200]);
    await expect(page).toHaveURL(new URL(returnTo, origin).href);
    expect(await readDetail(page, id)).toMatchObject({ version: 2, amountMinor: "200" });
    await page.goto(editURL);
    await expect(page.getByText("Version 2", { exact: true })).toBeVisible();
    const external = await mutate(page, `/api/transactions/${id}`, { ...command, version: 2, amountMinor: "300" });
    expect(external.status).toBe(200);
    if (!isTransactionDetail(external.payload)) throw new Error("Invalid external PATCH Detail");
    expect(external.payload).toMatchObject({ id, version: 3, amountMinor: "300" });
    await amount.fill("4.00");
    const stale = page.waitForResponse((response) => response.url().endsWith(`/api/transactions/${id}`) && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
    const conflict = await stale;
    statuses.push(conflict.status());
    expect(conflict.status()).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "RESOURCE_CONFLICT", currentVersion: 3, currentTransaction: { id, version: 3, amountMinor: "300" } });
    await expect(page.getByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/)).toBeVisible();
    await expect(amount).toHaveValue("4.00");
    expect(incomeWrites).toBe(3);
    expect(await readDetail(page, id)).toMatchObject({ version: 3, amountMinor: "300" });
    await page.getByRole("main").screenshot({ path: info.outputPath("par222-income-conflict.png") });
    await page.getByRole("button", { name: "ใช้ข้อมูลล่าสุดในฟอร์ม", exact: true }).click();
    await page.getByRole("button", { name: "ยืนยันแทนค่าฟอร์ม", exact: true }).click();
    await expect(amount).toHaveValue("3.00");
    await expect(page.getByText("Version 3", { exact: true })).toBeVisible();
    await amount.fill("4.00");
    const recovery = page.waitForResponse((response) => response.url().endsWith(`/api/transactions/${id}`) && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
    statuses.push((await recovery).status());
    expect(statuses).toEqual([200, 409, 200]);
    await expect(page).toHaveURL(new URL(returnTo, origin).href);
    expect(incomeWrites).toBe(4);
    expect(await readDetail(page, id)).toMatchObject({ version: 4, amountMinor: "400" });
    await page.getByRole("main").screenshot({ path: info.outputPath("par222-income-recovered.png") });
  } finally { page.off("request", countIncome); }

  const deleteStatuses: number[] = [], undoStatuses: number[] = [];
  const recordLifecycle = (response: Response) => {
    const path = new URL(response.url()).pathname;
    if (response.request().method() === "DELETE" && path.startsWith("/api/transactions/")) deleteStatuses.push(response.status());
    if (response.request().method() === "POST" && path === "/api/transactions/undo") undoStatuses.push(response.status());
  };
  page.on("response", recordLifecycle);
  try {
    await verifyTransactionLifecycleState(page, info);
    await verifyLifecycleSessionReset(page, info);
  } finally { page.off("response", recordLifecycle); }
  expect(deleteStatuses).toContain(200); expect(deleteStatuses).toContain(409);
  expect(undoStatuses).toContain(200); expect(undoStatuses).toContain(410);
  await expect(page).toHaveURL(/\/login$/);
  expect(errors).toEqual([]);
  await page.screenshot({ path: info.outputPath("par222-session-reset.png") });
  await info.attach("par222-redacted-detail-evidence", { contentType: "application/json", body: Buffer.from(JSON.stringify({
    recordedAt: new Date().toISOString(), origin, signupStatus: 201, onboardingStatus: 201,
    expenseWrites, expenseStatuses, expensePersistedVersion: 4, incomeWrites, incomeUIStatuses: statuses,
    incomeExternalStatus: 200, incomePersistedVersion: 4, incomePersistedAmountMinor: "400",
    deleteStatuses, undoStatuses, lifecycleStateFixture: "completed", lifecycleSessionReset: "completed", pageErrors: errors.length,
  }, null, 2)) });
});
