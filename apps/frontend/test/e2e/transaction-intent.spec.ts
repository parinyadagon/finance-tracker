import { expect, test, type Page, type Route, type TestInfo } from "@playwright/test";
import { z } from "zod";
import { isAccountList } from "@/lib/api/account";
import { isIncomeResponse, isRecentTransactionList } from "@/features/transactions/api/contract";
import type { IncomeResponse } from "@/lib/api/generated/ledger";
import { chooseOption } from "./controls";
import { resolveAPIRequestTarget } from "./request-target";

type TransactionType = "income" | "expense";
type Attempt = { key: string; body: string; status: number; result: IncomeResponse };
type Draft = { accountLabel: string; categoryLabel: string; amount: string; note: string; time: string; date: string };
type Evidence = { scenario: string; type: TransactionType; requests: number; statuses: number[]; sameKey?: boolean; sameBody?: boolean; sameResult?: boolean; rows?: number; balanceMinor?: string };

const previewOrigin = "https://preview.finance-tracker.localhost";
const password = "ref01-fixture-password-1234";
const names = {
  income: { account: "บัญชีปลายทาง", category: "หมวดรายรับ", submit: "บันทึกรายรับ", success: "บันทึกรายรับแล้ว", tab: "รายรับ" },
  expense: { account: "บัญชีต้นทาง", category: "หมวดรายจ่าย", submit: "บันทึกรายจ่าย", success: "บันทึกรายจ่ายแล้ว", tab: "รายจ่าย" },
};

function gate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

async function hydrateAuth(page: Page, firstLabel: string, button: string) {
  await expect.poll(async () => {
    await page.getByRole("button", { name: button, exact: true }).click();
    return page.getByLabel(firstLabel, { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
}

async function register(page: Page, username: string, accountName: string) {
  await page.goto("/sign-up");
  await hydrateAuth(page, "ชื่อผู้ใช้", "สร้างบัญชี");
  await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(username);
  await page.getByLabel("อีเมล", { exact: true }).fill(`${username}@example.com`);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill(password);
  const signedUp = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
  expect((await signedUp).status()).toBe(201);
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(accountName);
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)", { exact: true }).fill("1,000.00");
  const onboarded = page.waitForResponse((response) => response.url().endsWith("/api/onboarding/complete") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
  expect((await onboarded).status()).toBe(201);
  await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
}

async function readLedger(page: Page) {
  const raw = await page.evaluate(async () => {
    const accountsResponse = await fetch("/api/accounts", { cache: "no-store" });
    const recentResponse = await fetch("/api/transactions/recent", { cache: "no-store" });
    if (!accountsResponse.ok || !recentResponse.ok) throw new Error("Ledger read failed");
    const accounts: unknown = await accountsResponse.json();
    const recent: unknown = await recentResponse.json();
    return { accounts, recent };
  });
  if (!isAccountList(raw.accounts) || !isRecentTransactionList(raw.recent)) throw new Error("Invalid ledger response");
  return { accounts: raw.accounts, recent: raw.recent };
}

async function switchType(page: Page, type: TransactionType) {
  await page.getByRole("tab", { name: names[type].tab, exact: true }).click();
  await expect(page.getByRole("heading", { name: type === "income" ? "เพิ่มรายรับ" : "เพิ่มรายจ่าย", exact: true })).toBeVisible();
}

async function fillDraft(page: Page, type: TransactionType, accountId: string, amount: string, note: string): Promise<Draft> {
  await chooseOption(page, page.getByLabel(names[type].account, { exact: true }), accountId);
  await chooseOption(page, page.getByLabel(names[type].category, { exact: true }), { index: 1 });
  await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill(amount);
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(note);
  return {
    accountLabel: await page.getByLabel(names[type].account, { exact: true }).locator('[data-slot="select-value"]').innerText(),
    categoryLabel: await page.getByLabel(names[type].category, { exact: true }).locator('[data-slot="select-value"]').innerText(),
    amount, note,
    time: await page.getByLabel("เวลา (Asia/Bangkok)", { exact: true }).inputValue(),
    date: await page.getByLabel("วันที่ (Asia/Bangkok)", { exact: true }).innerText(),
  };
}

async function expectLockedDraft(page: Page, type: TransactionType, draft: Draft) {
  for (const label of [names[type].account, names[type].category, "จำนวนเงิน (บาท)", "หมายเหตุ (ไม่บังคับ)", "เวลา (Asia/Bangkok)", "วันที่ (Asia/Bangkok)"]) {
    await expect(page.getByLabel(label, { exact: true })).toBeDisabled();
  }
  await expect(page.getByLabel(names[type].account, { exact: true }).locator('[data-slot="select-value"]')).toHaveText(draft.accountLabel);
  await expect(page.getByLabel(names[type].category, { exact: true }).locator('[data-slot="select-value"]')).toHaveText(draft.categoryLabel);
  await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue(draft.amount);
  await expect(page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true })).toHaveValue(draft.note);
  await expect(page.getByLabel("เวลา (Asia/Bangkok)", { exact: true })).toHaveValue(draft.time);
  await expect(page.getByLabel("วันที่ (Asia/Bangkok)", { exact: true })).toHaveText(draft.date);
  await expect(page.locator('form button[type="submit"]')).toBeDisabled();
}

async function repeatedSubmit(page: Page) {
  await page.locator("form").evaluate((form) => {
    if (!(form instanceof HTMLFormElement)) throw new Error("Transaction form missing");
    form.requestSubmit();
    form.requestSubmit();
  });
}

async function cancelUnload(page: Page) {
  const dialogPromise = page.waitForEvent("dialog");
  const reload = page.reload({ timeout: 10_000 }).then(() => "reloaded", () => "cancelled");
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  expect(await reload).toBe("cancelled");
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.getByRole("main").screenshot({ path });
  await info.attach(name, { path, contentType: "image/png" });
}

async function holdCommittedResponse(page: Page, type: TransactionType, firstResponse: "abort" | "fulfill" = "abort") {
  const committed = gate();
  const release = gate();
  const completed = gate();
  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  const attempts: Attempt[] = [];
  const endpoint = `**/api/transactions/${type}`;
  const handler = async (route: Route) => {
    if (route.request().method() !== "POST") { await route.continue(); return; }
    const headers = await route.request().allHeaders();
    const key = headers["idempotency-key"];
    const body = route.request().postData();
    if (!key || !body) throw new Error("Missing transaction intent wire data");
    const response = await route.fetch({ url: `${target.baseURL}/api/transactions/${type}`, headers: { ...headers, Host: target.host } });
    const result: unknown = await response.json();
    expect(response.status()).toBe(201);
    if (!isIncomeResponse(result)) throw new Error("Invalid transaction result");
    attempts.push({ key, body, status: response.status(), result });
    if (attempts.length === 1) {
      committed.release();
      await release.promise;
      try {
        if (firstResponse === "abort") await route.abort("failed");
        else await route.fulfill({ response });
      } catch (error) {
        if (firstResponse !== "fulfill" || new URL(page.url()).pathname !== "/login") throw error;
      }
      finally { completed.release(); }
    } else await route.fulfill({ response });
  };
  await page.route(endpoint, handler);
  return { attempts, committed: committed.promise, release: release.release, completed: completed.promise, remove: () => page.unroute(endpoint, handler) };
}

test.use({ trace: "off", video: "off" });

test.describe("PAR-210 transaction intent on real Preview", () => {
  test.describe.configure({ mode: "serial", retries: 0 });
  test.skip(process.env.REF01_E2E !== "1", "REF01_E2E=1 explicitly opts into one local fixture signup");

  test("preserves both intent contexts, explicit replay, validation and session reset", async ({ page, baseURL }, info) => {
    test.setTimeout(180_000);
    if (new URL(baseURL ?? previewOrigin).origin !== previewOrigin) throw new Error("REF-01 E2E only accepts the local HTTPS Preview origin");
    const suffix = Date.now().toString(36);
    const username = `ref01_${suffix}`;
    const accountName = `บัญชี REF-01 ${suffix}`;
    const evidence: Evidence[] = [];
    await register(page, username, accountName);
    const initial = await readLedger(page);
    expect(initial.accounts).toHaveLength(1);
    const account = initial.accounts[0];
    if (!account) throw new Error("Onboarding account missing");
    expect(account.balanceMinor).toBe("100000");
    expect(initial.recent).toEqual([]);
    await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();

    const incomeDraft = await fillDraft(page, "income", account.id, "1,250.75", `  รายรับ REF-01 ${suffix}  `);
    const income = await holdCommittedResponse(page, "income");
    const expense = await holdCommittedResponse(page, "expense");
    try {
      await repeatedSubmit(page);
      await income.committed;
      await expectLockedDraft(page, "income", incomeDraft);
      expect(income.attempts.length).toBe(1);

      await switchType(page, "expense");
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toBeEnabled();
      const expenseDraft = await fillDraft(page, "expense", account.id, "250.25", `  รายจ่าย REF-01 ${suffix}  `);
      await repeatedSubmit(page);
      await expense.committed;
      await expectLockedDraft(page, "expense", expenseDraft);
      expense.release();
      await expense.completed;
      await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
      await screenshot(page, info, "expense-unresolved-independent-context");

      await switchType(page, "income");
      await expectLockedDraft(page, "income", incomeDraft);
      income.release();
      await income.completed;
      await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
      const reads = page.waitForResponse((response) => response.url().endsWith("/api/transactions/recent") && response.request().method() === "GET");
      await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click();
      expect((await reads).status()).toBe(200);
      await expect(page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true })).toBeEnabled();
      await expectLockedDraft(page, "income", incomeDraft);
      await page.getByRole("link", { name: "รายการ", exact: true }).click();
      await expect(page.getByRole("heading", { name: "รายการธุรกรรม", exact: true })).toBeVisible();
      await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
      await expectLockedDraft(page, "income", incomeDraft);
      await cancelUnload(page);
      await expectLockedDraft(page, "income", incomeDraft);
      expect(income.attempts.length).toBe(1);
      expect(expense.attempts.length).toBe(1);
      await screenshot(page, info, "income-unresolved-after-navigation-read-unload");

      await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true }).click();
      await expect(page.getByText(names.income.success, { exact: true })).toBeVisible();
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toBeEnabled();
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("");
      await switchType(page, "expense");
      await expectLockedDraft(page, "expense", expenseDraft);
      await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true }).click();
      await expect(page.getByText(names.expense.success, { exact: true })).toBeVisible();
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toBeEnabled();
      for (const [type, operation] of [["income", income], ["expense", expense]] as const) {
        const [first, retry] = operation.attempts;
        if (!first || !retry) throw new Error("Explicit retry attempt missing");
        expect(operation.attempts.length).toBe(2);
        const sameKey = first.key === retry.key;
        const sameBody = first.body === retry.body;
        const sameResult = first.result.id === retry.result.id && first.result.version === retry.result.version;
        expect(sameKey).toBe(true); expect(sameBody).toBe(true); expect(sameResult).toBe(true);
        evidence.push({ scenario: "explicit replay after committed response loss", type, requests: operation.attempts.length, statuses: operation.attempts.map(({ status }) => status), sameKey, sameBody, sameResult });
      }
      let settledDialogs = 0;
      page.on("dialog", async (dialog) => { settledDialogs++; await dialog.dismiss(); });
      await page.reload();
      expect(settledDialogs).toBe(0);
      page.removeAllListeners("dialog");
      expect(income.attempts.length).toBe(2); expect(expense.attempts.length).toBe(2);
      const saved = await readLedger(page);
      expect(saved.accounts.find(({ id }) => id === account.id)?.balanceMinor).toBe("200050");
      for (const type of ["income", "expense"] as const) {
        const rows = saved.recent.filter((row) => row.type === type);
        expect(rows).toHaveLength(1);
        expect(rows[0]?.amountMinor).toBe(type === "income" ? "125075" : "25025");
        evidence.push({ scenario: "one ledger row and exact balance after settled reload", type, requests: 2, statuses: [201, 201], rows: rows.length, balanceMinor: "200050" });
      }
      await screenshot(page, info, "settled-replay-one-row-exact-balance");
      await info.attach("ref01-replay-redacted-evidence", { body: Buffer.from(JSON.stringify(evidence, null, 2)), contentType: "application/json" });
    } finally {
      income.release(); expense.release();
      await income.remove(); await expense.remove();
    }

    for (const type of ["income", "expense"] as const) {
      await switchType(page, type);
      const before = await readLedger(page);
      const draft = await fillDraft(page, type, account.id, "1,234.50", `  validation ${type} ${suffix}  `);
      const target = resolveAPIRequestTarget(new URL(page.url()).origin);
      const endpoint = `**/api/transactions/${type}`;
      let rejected = 0;
      await page.route(endpoint, async (route) => {
        const original = z.record(z.string(), z.unknown()).parse(route.request().postDataJSON());
        const response = await route.fetch({ url: `${target.baseURL}/api/transactions/${type}`, headers: { ...await route.request().allHeaders(), Host: target.host }, postData: JSON.stringify({ ...original, amountMinor: "0" }) });
        expect(response.status()).toBe(422);
        const error: unknown = await response.json();
        expect(error).toMatchObject({ code: "VALIDATION_ERROR", fieldErrors: { amountMinor: ["invalid"] } });
        rejected++;
        await route.fulfill({ response });
      });
      try {
        await page.getByRole("button", { name: names[type].submit, exact: true }).click();
        await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveAttribute("aria-invalid", "true");
        await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toBeEnabled();
        await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue(draft.amount);
        await expect(page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true })).toHaveValue(draft.note);
        await expect(page.getByText("จำนวนเงินไม่ถูกต้องหรือทำให้ยอดบัญชีเกินขอบเขตที่รองรับ", { exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true })).toHaveCount(0);
        expect(rejected).toBe(1);
        expect(await readLedger(page)).toEqual(before);
        evidence.push({ scenario: "injected amountMinor=0 receives real terminal validation; no write", type, requests: rejected, statuses: [422], rows: before.recent.length, balanceMinor: "200050" });
        await screenshot(page, info, `${type}-server-validation-raw-draft`);
      } finally { await page.unroute(endpoint); }
    }

    await switchType(page, "expense");
    await fillDraft(page, "expense", account.id, "10.00", `reload-memory ${suffix}`);
    const forgotten = await holdCommittedResponse(page, "expense");
    try {
      await page.getByRole("button", { name: names.expense.submit, exact: true }).click();
      await forgotten.committed;
      forgotten.release();
      await forgotten.completed;
      await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
      const warning = page.waitForEvent("dialog");
      const reload = page.reload();
      const dialog = await warning;
      expect(dialog.type()).toBe("beforeunload");
      await dialog.accept();
      await reload;
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toBeEnabled();
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("");
      await expect(page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true })).toHaveCount(0);
      expect(forgotten.attempts.length).toBe(1);
      const afterReload = await readLedger(page);
      expect(afterReload.recent).toHaveLength(3);
      expect(afterReload.accounts.find(({ id }) => id === account.id)?.balanceMinor).toBe("199050");
      evidence.push({ scenario: "accepted full reload forgets memory intent without implicit retry", type: "expense", requests: 1, statuses: [201], rows: 3, balanceMinor: "199050" });
    } finally { forgotten.release(); await forgotten.remove(); }

    await switchType(page, "income");
    await fillDraft(page, "income", account.id, "20.00", `late-session ${suffix}`);
    const late = await holdCommittedResponse(page, "income", "fulfill");
    let logoutDialogs = 0;
    page.on("dialog", async (dialog) => { logoutDialogs++; await dialog.dismiss(); });
    try {
      await page.getByRole("button", { name: names.income.submit, exact: true }).click();
      await late.committed;
      const loggedOut = page.waitForResponse((response) => response.url().endsWith("/api/auth/logout") && response.request().method() === "POST");
      await page.getByRole("button", { name: "ออกจากระบบ", exact: true }).click();
      expect((await loggedOut).status()).toBe(204);
      await expect(page).toHaveURL(/\/login$/);
      expect(logoutDialogs).toBe(0);
      late.release();
      await late.completed;
      await hydrateAuth(page, "อีเมลหรือชื่อผู้ใช้", "เข้าสู่ระบบ");
      await page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true }).fill(username);
      await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
      const loggedIn = page.waitForResponse((response) => response.url().endsWith("/api/auth/login") && response.request().method() === "POST");
      await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
      expect((await loggedIn).status()).toBe(200);
      await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
      await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toBeEnabled();
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("");
      await expect(page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true })).toHaveCount(0);
      await expect(page.getByText(names.income.success, { exact: true })).toHaveCount(0);
      expect(late.attempts.length).toBe(1);
      const final = await readLedger(page);
      expect(final.recent).toHaveLength(4);
      expect(final.accounts.find(({ id }) => id === account.id)?.balanceMinor).toBe("201050");
      evidence.push({ scenario: "logout reset while committed response held; fresh login has no intent or outcome", type: "income", requests: late.attempts.length, statuses: [201], rows: final.recent.length, balanceMinor: "201050" });
      await screenshot(page, info, "fresh-session-no-resurrected-intent");
    } finally {
      late.release();
      await late.remove();
      page.removeAllListeners("dialog");
      await info.attach("ref01-redacted-evidence", { body: Buffer.from(JSON.stringify(evidence, null, 2)), contentType: "application/json" });
    }
  });
});
